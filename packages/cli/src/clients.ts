import { existsSync } from 'node:fs';
import path from 'node:path';

import type { ClientDefinition, ClientId, DetectionResult } from './types.ts';

export const CLIENTS: ClientDefinition[] = [
  {
    id: 'claude-code',
    label: 'Claude Code',
    mcp: { configRelativePath: '.mcp.json', format: 'json' },
    skillRelativeDir: path.join('.claude', 'skills'),
    notes: [],
  },
  {
    id: 'cursor',
    label: 'Cursor',
    mcp: { configRelativePath: path.join('.cursor', 'mcp.json'), format: 'json' },
    routingNote: { relativePath: path.join('.cursor', 'rules', 'soundcheck-live.mdc'), kind: 'dedicated-file' },
    notes: [],
  },
  {
    id: 'codex',
    label: 'Codex',
    mcp: { configRelativePath: path.join('.codex', 'config.toml'), format: 'toml' },
    routingNote: { relativePath: 'AGENTS.md', kind: 'shared-block' },
    notes: [],
  },
  {
    id: 'gemini-cli',
    label: 'Gemini CLI',
    mcp: { configRelativePath: path.join('.gemini', 'settings.json'), format: 'json' },
    skillRelativeDir: path.join('.gemini', 'skills'),
    routingNote: { relativePath: 'GEMINI.md', kind: 'shared-block' },
    notes: [],
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    skillRelativeDir: path.join('.opencode', 'skills'),
    routingNote: { relativePath: 'AGENTS.md', kind: 'shared-block' },
    notes: [
      'MCP config is not written for OpenCode: its schema differs between the 1.x (top-level "mcp") and 2.x ("mcp.servers") config versions and this tool does not guess which one you run. Use `opencode mcp add` or see https://opencode.ai/docs/mcp-servers.',
    ],
  },
  {
    id: 'pi',
    label: 'Pi',
    skillRelativeDir: path.join('.agents', 'skills'),
    notes: ['MCP config is not written for Pi; this tool only installs the skill at the shared .agents/skills/ location it documents.'],
  },
  {
    id: 'hermes',
    label: 'Hermes Agent',
    skillRelativeDir: path.join('.agents', 'skills'),
    notes: [
      'MCP config is not written for Hermes Agent; this tool only installs the skill at the shared .agents/skills/ location it documents.',
      'Hermes does not auto-load project skills from an untrusted checkout: run `hermes skills trust` in this project first.',
    ],
  },
  {
    id: 'openclaw',
    label: 'OpenClaw',
    skillRelativeDir: path.join('.agents', 'skills'),
    notes: [
      'MCP config is not written for OpenClaw; this tool only installs the skill at the project .agents/skills/ location it documents.',
    ],
  },
];

export function clientById(id: ClientId): ClientDefinition {
  const found = CLIENTS.find((client) => client.id === id);
  if (!found) throw new Error(`unknown client "${id}"`);
  return found;
}

export function jsonServerEntry(client: ClientId, url: string): Record<string, unknown> {
  if (client === 'claude-code') return { type: 'http', url };
  if (client === 'gemini-cli') return { httpUrl: url };
  return { url };
}

function hasCommand(name: string): boolean {
  const pathVar = process.env.PATH ?? '';
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat'] : [''];
  return pathVar.split(path.delimiter).some((dir) => {
    if (!dir) return false;
    return exts.some((ext) => existsSync(path.join(dir, `${name}${ext}`)));
  });
}

function detectReasons(client: ClientId, cwd: string, homeDir: string): string[] {
  const reasons: string[] = [];
  const projectDir = (rel: string, label = `found ${rel}/ in the project`) => {
    if (existsSync(path.join(cwd, rel))) reasons.push(label);
  };
  const homeDirCheck = (rel: string, label = `found ~/${rel}/`) => {
    if (existsSync(path.join(homeDir, rel))) reasons.push(label);
  };
  const command = (name: string) => {
    if (hasCommand(name)) reasons.push(`found ${name} on PATH`);
  };

  switch (client) {
    case 'claude-code':
      projectDir('.claude');
      if (existsSync(path.join(cwd, '.mcp.json'))) reasons.push('found .mcp.json in the project');
      command('claude');
      break;
    case 'cursor':
      projectDir('.cursor');
      homeDirCheck('.cursor');
      break;
    case 'codex':
      projectDir('.codex');
      homeDirCheck('.codex');
      command('codex');
      break;
    case 'gemini-cli':
      projectDir('.gemini');
      homeDirCheck('.gemini');
      command('gemini');
      break;
    case 'opencode':
      projectDir('.opencode');
      homeDirCheck(path.join('.config', 'opencode'), 'found ~/.config/opencode/');
      command('opencode');
      break;
    case 'pi':
      homeDirCheck('.pi');
      command('pi');
      break;
    case 'hermes':
      projectDir('.hermes');
      homeDirCheck('.hermes');
      command('hermes');
      break;
    case 'openclaw':
      homeDirCheck('.openclaw');
      command('openclaw');
      break;
  }
  return reasons;
}

export function detectClients(cwd: string, homeDir: string): DetectionResult[] {
  return CLIENTS.map((client) => {
    const reasons = detectReasons(client.id, cwd, homeDir);
    return { id: client.id, label: client.label, present: reasons.length > 0, reasons };
  });
}
