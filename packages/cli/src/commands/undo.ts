import { formatUndoResults } from '../output.ts';
import { performUndo } from '../undo.ts';
import type { AgentFormat } from '../types.ts';

export interface UndoOptions {
  cwd: string;
  agent?: AgentFormat | undefined;
  stdout: NodeJS.WritableStream;
}

export function runUndoCommand(options: UndoOptions): number {
  const results = performUndo(options.cwd);
  options.stdout.write(`${formatUndoResults(results, options.agent)}\n`);
  return 0;
}
