import { AGENT_SESSION_EXAMPLE, AGENT_SESSION_EXAMPLE_COMMAND, API_KEY_GUIDANCE, SKILL_INSTALL_NOTE, SKILL_NAME } from './constants.ts';
import type { DoctorReport } from './doctor.ts';
import type {
  AgentFormat,
  ApplyResult,
  ArtifactApplyResult,
  ClientPlan,
  DetectionResult,
  FileArtifactChange,
  InitOutcome,
  Plan,
  UndoClientResult,
} from './types.ts';

function actionLabel(action: string): string {
  if (action === 'add') return 'will add';
  if (action === 'unchanged') return 'already set, no change';
  return 'SKIPPED: a different entry already exists here';
}

function artifactKindLabel(kind: string): string {
  return kind === 'skill' ? 'Skill' : 'Routing note';
}

function formatArtifactLine(artifact: FileArtifactChange): string {
  return `  - ${artifactKindLabel(artifact.kind)} (${artifact.path}): ${actionLabel(artifact.action)}`;
}

export function formatPlanHuman(plan: Plan): string {
  const lines: string[] = [];
  for (const clientPlan of plan.clientPlans) {
    lines.push(clientPlan.client.label);
    if (clientPlan.client.mcp && clientPlan.configPath) {
      lines.push(`  MCP config (${clientPlan.configPath}):`);
      for (const change of clientPlan.changes) {
        lines.push(`    - ${change.serverName}: ${actionLabel(change.action)}`);
      }
    } else {
      lines.push('  MCP config: not supported for this client');
    }
    for (const artifact of clientPlan.artifacts) lines.push(formatArtifactLine(artifact));
    for (const note of clientPlan.client.notes) lines.push(`  note: ${note}`);
  }
  lines.push('');
  lines.push(`Skill reference (full skill): ${plan.skillCommand}`);
  lines.push(SKILL_INSTALL_NOTE);
  lines.push(API_KEY_GUIDANCE);
  return lines.join('\n');
}

function clientPlanToValue(clientPlan: ClientPlan): Record<string, unknown> {
  return {
    client: clientPlan.client.id,
    configPath: clientPlan.configPath,
    fileExistsBefore: clientPlan.fileExistsBefore,
    changes: clientPlan.changes.map((change) => ({ serverName: change.serverName, action: change.action })),
    artifacts: clientPlan.artifacts.map((artifact) => ({ kind: artifact.kind, path: artifact.path, action: artifact.action })),
    notes: clientPlan.client.notes,
  };
}

function planToValue(plan: Plan): Record<string, unknown> {
  return {
    includePublic: plan.includePublic,
    skillCommand: plan.skillCommand,
    clients: plan.clientPlans.map(clientPlanToValue),
  };
}

export function formatPlanJson(plan: Plan): string {
  return JSON.stringify({ command: 'init', ...planToValue(plan) }, null, 2);
}

export function formatPlanMarkdown(plan: Plan): string {
  const lines: string[] = ['# Soundcheck CLI plan', ''];
  for (const clientPlan of plan.clientPlans) {
    lines.push(`## ${clientPlan.client.label}`, '');
    if (clientPlan.client.mcp && clientPlan.configPath) {
      lines.push(`Config: \`${clientPlan.configPath}\``, '');
      lines.push('| Server | Action |', '| --- | --- |');
      for (const change of clientPlan.changes) lines.push(`| ${change.serverName} | ${change.action} |`);
    } else {
      lines.push('MCP config: not supported for this client');
    }
    if (clientPlan.artifacts.length > 0) {
      lines.push('', '| Artifact | Path | Action |', '| --- | --- | --- |');
      for (const artifact of clientPlan.artifacts) lines.push(`| ${artifactKindLabel(artifact.kind)} | \`${artifact.path}\` | ${artifact.action} |`);
    }
    for (const note of clientPlan.client.notes) lines.push('', `> ${note}`);
    lines.push('');
  }
  lines.push(`Skill install: \`${plan.skillCommand}\``);
  return lines.join('\n');
}

export function formatPlan(plan: Plan, agent?: AgentFormat): string {
  if (agent === 'json') return formatPlanJson(plan);
  if (agent === 'markdown') return formatPlanMarkdown(plan);
  return formatPlanHuman(plan);
}

function applyOutcomeLabel(outcome: string): string {
  if (outcome === 'wrote') return 'wrote';
  if (outcome === 'no-op') return 'already up to date';
  if (outcome === 'conflict-skipped') return 'skipped (conflicting entry present)';
  return 'skipped (config changed since the plan was shown; re-run init)';
}

function artifactResultsHuman(artifacts: ArtifactApplyResult[]): string[] {
  return artifacts.map((artifact) => `    - ${artifactKindLabel(artifact.kind)} (${artifact.path}): ${applyOutcomeLabel(artifact.outcome)}`);
}

export function formatApplyResultsHuman(results: ApplyResult[]): string {
  const lines: string[] = [];
  for (const result of results) {
    if (result.configPath) {
      lines.push(`${result.client}: ${applyOutcomeLabel(result.outcome)} (${result.configPath})`);
      if (result.conflictingServerNames.length > 0) {
        lines.push(`  conflicting, left untouched: ${result.conflictingServerNames.join(', ')}`);
      }
    } else {
      lines.push(`${result.client}: MCP config not supported for this client`);
    }
    lines.push(...artifactResultsHuman(result.artifacts));
  }
  return lines.join('\n');
}

function isReady(result: ApplyResult): boolean {
  const mcpOk = result.configPath === null || result.outcome === 'wrote' || result.outcome === 'no-op';
  const artifactsOk = result.artifacts.every((a) => a.outcome === 'wrote' || a.outcome === 'no-op');
  return mcpOk && artifactsOk;
}

const READY_LABEL = '\u2713 Ready';
const NEEDS_ATTENTION_LABEL = '\u26a0 Needs attention';
const STATUS_COLUMN_WIDTH = Math.max(READY_LABEL.length, NEEDS_ATTENTION_LABEL.length);

export function formatReadyTableHuman(results: ApplyResult[]): string {
  const clientColumnWidth = Math.max(0, ...results.map((result) => result.client.length));
  const lines = ['Summary:'];
  for (const result of results) {
    const mcp = result.configPath === null ? 'MCP: n/a' : `MCP: ${applyOutcomeLabel(result.outcome)}`;
    const artifactSummaries = result.artifacts.map((a) => `${artifactKindLabel(a.kind)}: ${applyOutcomeLabel(a.outcome)}`);
    const status = (isReady(result) ? READY_LABEL : NEEDS_ATTENTION_LABEL).padEnd(STATUS_COLUMN_WIDTH);
    const client = result.client.padEnd(clientColumnWidth);
    lines.push(`  ${status}  ${client}  ${[mcp, ...artifactSummaries].join(', ')}`);
  }
  return lines.join('\n');
}

export function formatApplyResults(results: ApplyResult[], agent?: AgentFormat): string {
  if (agent === 'json') return JSON.stringify({ command: 'init', results }, null, 2);
  if (agent === 'markdown') {
    const lines = ['# Soundcheck CLI apply result', '', '| Client | MCP | Artifacts | Conflicts |', '| --- | --- | --- | --- |'];
    for (const result of results) {
      const artifacts = result.artifacts.map((a) => `${a.kind}:${a.outcome}`).join(', ') || '-';
      lines.push(`| ${result.client} | ${result.configPath === null ? 'n/a' : result.outcome} | ${artifacts} | ${result.conflictingServerNames.join(', ') || '-'} |`);
    }
    return lines.join('\n');
  }
  return `${formatApplyResultsHuman(results)}\n${formatReadyTableHuman(results)}`;
}

export function formatDetectionHuman(detections: DetectionResult[]): string {
  return detections
    .map((detection) => `${detection.label}: ${detection.present ? 'detected' : 'not detected'}`)
    .join('\n');
}

export function formatDetection(detections: DetectionResult[], agent?: AgentFormat): string {
  if (agent === 'json') return JSON.stringify({ command: 'detect', detections }, null, 2);
  if (agent === 'markdown') {
    const lines = ['# Detected clients', '', '| Client | Present |', '| --- | --- |'];
    for (const detection of detections) lines.push(`| ${detection.label} | ${detection.present} |`);
    return lines.join('\n');
  }
  return formatDetectionHuman(detections);
}

export function formatUndoResultsHuman(results: UndoClientResult[]): string {
  if (results.length === 0) return 'Nothing to undo (no receipt found).';
  const lines: string[] = [];
  for (const result of results) {
    lines.push(`${result.client}${result.configPath ? ` (${result.configPath})` : ''}${result.fileDeleted ? ' - file removed' : ''}`);
    for (const server of result.servers) lines.push(`  - ${server.serverName}: ${server.outcome}`);
    for (const artifact of result.artifacts) lines.push(`  - ${artifactKindLabel(artifact.kind)} (${artifact.path}): ${artifact.outcome}`);
  }
  return lines.join('\n');
}

export function formatUndoResults(results: UndoClientResult[], agent?: AgentFormat): string {
  if (agent === 'json') return JSON.stringify({ command: 'undo', results }, null, 2);
  if (agent === 'markdown') {
    const lines = ['# Soundcheck CLI undo result', ''];
    if (results.length === 0) lines.push('Nothing to undo (no receipt found).');
    for (const result of results) {
      lines.push(`## ${result.client}`, '', result.configPath ? `Config: \`${result.configPath}\`` : 'Config: n/a', '');
      for (const server of result.servers) lines.push(`- ${server.serverName}: ${server.outcome}`);
      for (const artifact of result.artifacts) lines.push(`- ${artifactKindLabel(artifact.kind)} (\`${artifact.path}\`): ${artifact.outcome}`);
      lines.push('');
    }
    return lines.join('\n');
  }
  return formatUndoResultsHuman(results);
}

export function formatDoctorHuman(report: DoctorReport): string {
  const lines: string[] = [];
  for (const config of report.configs) {
    if (config.configPath === null) {
      lines.push(`${config.client}: MCP config not supported for this client`);
      continue;
    }
    lines.push(`${config.client} (${config.configPath}): ${config.fileExists ? 'present' : 'missing'}`);
    for (const server of config.servers) lines.push(`  - ${server.serverName}: ${server.present ? 'configured' : 'not configured'}`);
  }
  lines.push(`Skill (${SKILL_NAME}): ${report.skill.present ? 'found' : 'not found'}`);
  lines.push(
    `Public MCP reachability: ${report.publicMcp.ok ? 'ok' : 'failed'}${report.publicMcp.status ? ` (status ${report.publicMcp.status})` : ''}`
  );
  lines.push(
    `Member MCP auth challenge: ${report.memberMcp.ok ? 'ok (requires auth as expected)' : 'unexpected'}${
      report.memberMcp.status ? ` (status ${report.memberMcp.status})` : ''
    }`
  );
  lines.push(`Overall: ${report.healthy ? 'healthy' : 'needs attention'}`);
  return lines.join('\n');
}

export function formatDoctor(report: DoctorReport, agent?: AgentFormat): string {
  if (agent === 'json') return JSON.stringify({ command: 'doctor', ...report }, null, 2);
  if (agent === 'markdown') {
    const lines = ['# Soundcheck CLI doctor', ''];
    for (const config of report.configs) {
      if (config.configPath === null) {
        lines.push(`## ${config.client}`, '', 'MCP config not supported for this client', '');
        continue;
      }
      lines.push(`## ${config.client}`, '', `Config: \`${config.configPath}\` (${config.fileExists ? 'present' : 'missing'})`, '');
      for (const server of config.servers) lines.push(`- ${server.serverName}: ${server.present ? 'configured' : 'not configured'}`);
      lines.push('');
    }
    lines.push(`Skill (${SKILL_NAME}): ${report.skill.present ? 'found' : 'not found'}`);
    lines.push(`Public MCP: ${report.publicMcp.ok ? 'ok' : 'failed'}`);
    lines.push(`Member MCP auth challenge: ${report.memberMcp.ok ? 'ok' : 'unexpected'}`);
    lines.push(`Overall: ${report.healthy ? 'healthy' : 'needs attention'}`);
    return lines.join('\n');
  }
  return formatDoctorHuman(report);
}

export function formatAgentSessionFooter(): string {
  return [
    '',
    'In a new agent session, ask:',
    `  "${AGENT_SESSION_EXAMPLE}"`,
    `  (no key needed -- or run it yourself: ${AGENT_SESSION_EXAMPLE_COMMAND})`,
  ].join('\n');
}

function initOutcomeHuman(outcome: InitOutcome): string {
  if (outcome.mode === 'detect') {
    return `${formatDetectionHuman(outcome.detections)}\nPass --client <id> to build a plan (run with --help to list client ids).`;
  }
  if (outcome.mode === 'no-selection') return 'No clients selected; nothing to do.';
  if (outcome.mode === 'dry-run') return formatPlanHuman(outcome.plan);
  if (outcome.mode === 'awaiting-approval') {
    return `${formatPlanHuman(outcome.plan)}\n\nPass --yes to apply this plan (no changes were made).`;
  }
  if (outcome.mode === 'not-approved') return `${formatPlanHuman(outcome.plan)}\n\nNot applied.`;
  if (outcome.mode === 'rolled-back') {
    const undone = formatUndoResultsHuman(outcome.undone);
    return [
      `FAILED: could not record this change for undo (${outcome.receiptWriteError}), so it was rolled back; nothing was left in place.`,
      '',
      undone,
    ].join('\n');
  }
  return `${formatReadyTableHuman(outcome.results)}${formatAgentSessionFooter()}`;
}

function initOutcomeValue(outcome: InitOutcome): Record<string, unknown> {
  if (outcome.mode === 'detect') return { mode: outcome.mode, detections: outcome.detections };
  if (outcome.mode === 'no-selection') return { mode: outcome.mode };
  if (outcome.mode === 'applied') {
    return { mode: outcome.mode, plan: planToValue(outcome.plan), results: outcome.results };
  }
  if (outcome.mode === 'rolled-back') {
    return { mode: outcome.mode, plan: planToValue(outcome.plan), receiptWriteError: outcome.receiptWriteError, undone: outcome.undone };
  }
  return { mode: outcome.mode, plan: planToValue(outcome.plan) };
}

function initOutcomeMarkdown(outcome: InitOutcome): string {
  if (outcome.mode === 'detect') {
    return `${formatDetection(outcome.detections, 'markdown')}\n\nPass \`--client <id>\` to build a plan.`;
  }
  if (outcome.mode === 'no-selection') return '# Soundcheck CLI init\n\nNo clients selected; nothing to do.';
  if (outcome.mode === 'dry-run') return formatPlanMarkdown(outcome.plan);
  if (outcome.mode === 'awaiting-approval') return `${formatPlanMarkdown(outcome.plan)}\n\n_Pass \`--yes\` to apply; nothing was written._`;
  if (outcome.mode === 'not-approved') return `${formatPlanMarkdown(outcome.plan)}\n\n_Not applied._`;
  if (outcome.mode === 'rolled-back') {
    return [
      '**FAILED:** could not record this change for undo, so it was rolled back.',
      '',
      `Error: ${outcome.receiptWriteError}`,
      '',
      formatUndoResults(outcome.undone, 'markdown'),
    ].join('\n');
  }
  return [formatPlanMarkdown(outcome.plan), '', formatApplyResults(outcome.results, 'markdown')].join('\n');
}

export function formatInitOutcome(outcome: InitOutcome, agent?: AgentFormat): string {
  if (agent === 'json') return JSON.stringify({ command: 'init', ...initOutcomeValue(outcome) }, null, 2);
  if (agent === 'markdown') return initOutcomeMarkdown(outcome);
  return initOutcomeHuman(outcome);
}
