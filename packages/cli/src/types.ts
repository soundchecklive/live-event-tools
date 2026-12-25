export type ClientId =
  | 'claude-code'
  | 'cursor'
  | 'codex'
  | 'gemini-cli'
  | 'opencode'
  | 'pi'
  | 'hermes'
  | 'openclaw';

export type ConfigFormat = 'json' | 'toml';

export interface McpSupport {
  configRelativePath: string;
  format: ConfigFormat;
}

export type RoutingNoteKind = 'dedicated-file' | 'shared-block';

export interface RoutingNoteSupport {
  relativePath: string;
  kind: RoutingNoteKind;
}

export interface ClientDefinition {
  id: ClientId;
  label: string;
  mcp?: McpSupport;
  skillRelativeDir?: string;
  routingNote?: RoutingNoteSupport;
  notes: string[];
}

export interface DetectionResult {
  id: ClientId;
  label: string;
  present: boolean;
  reasons: string[];
}

export type ChangeAction = 'add' | 'unchanged' | 'conflict';

export interface ServerChange {
  serverName: string;
  action: ChangeAction;
  expected: unknown;
  currentPresent: boolean;
}

export type ArtifactKind = 'skill' | 'routing-note';

export interface FileArtifactChange {
  kind: ArtifactKind;
  path: string;
  action: ChangeAction;
}

export interface ClientPlan {
  client: ClientDefinition;
  configPath: string | null;
  fileExistsBefore: boolean;
  changes: ServerChange[];
  artifacts: FileArtifactChange[];
}

export interface Plan {
  cwd: string;
  clientPlans: ClientPlan[];
  includePublic: boolean;
  skillCommand: string;
}

export interface ReceiptEntry {
  client: ClientId;
  configPath?: string;
  fileCreated: boolean;
  serverNamesAdded: string[];
  skillPath?: string;
  routingNotePath?: string;
  routingNoteFileCreated?: boolean;
}

export interface Receipt {
  version: number;
  createdAtIso: string;
  entries: ReceiptEntry[];
}

export type ApplyOutcome = 'wrote' | 'no-op' | 'conflict-skipped' | 'stale-skipped';

export interface ArtifactApplyResult {
  kind: ArtifactKind;
  path: string;
  outcome: ApplyOutcome;
}

export interface ApplyResult {
  client: ClientId;
  configPath: string | null;
  outcome: ApplyOutcome;
  conflictingServerNames: string[];
  artifacts: ArtifactApplyResult[];
}

export type UndoOutcome = 'removed' | 'already-absent' | 'preserved-modified';

export interface UndoServerResult {
  serverName: string;
  outcome: UndoOutcome;
}

export interface UndoArtifactResult {
  kind: ArtifactKind;
  path: string;
  outcome: UndoOutcome;
}

export interface UndoClientResult {
  client: ClientId;
  configPath: string | null;
  servers: UndoServerResult[];
  fileDeleted: boolean;
  artifacts: UndoArtifactResult[];
}

export type AgentFormat = 'json' | 'markdown';

export type InitOutcome =
  | { mode: 'detect'; detections: DetectionResult[] }
  | { mode: 'no-selection' }
  | { mode: 'dry-run'; plan: Plan }
  | { mode: 'awaiting-approval'; plan: Plan }
  | { mode: 'not-approved'; plan: Plan }
  | { mode: 'applied'; plan: Plan; results: ApplyResult[] }
  | { mode: 'rolled-back'; plan: Plan; receiptWriteError: string; undone: UndoClientResult[] };
