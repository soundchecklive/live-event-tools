import os from 'node:os';

import { renderBanner } from '../banner.ts';
import { CLIENTS, detectClients } from '../clients.ts';
import { formatInitOutcome } from '../output.ts';
import { applyPlan, buildPlan } from '../plan.ts';
import { confirm, selectClients } from '../prompt.ts';
import { mergeReceiptEntries, readReceipt, writeReceipt } from '../receipt.ts';
import type { AgentFormat, ClientId, InitOutcome } from '../types.ts';
import { undoEntries } from '../undo.ts';

export interface InitOptions {
  clientIds: ClientId[];
  dryRun: boolean;
  yes: boolean;
  includePublic: boolean;
  agent?: AgentFormat | undefined;
  cwd: string;
  homeDir: string;
  isTTY: boolean;
  stdin: NodeJS.ReadableStream;
  stdout: NodeJS.WritableStream;
}

const VALID_CLIENT_IDS = new Set<string>(CLIENTS.map((client) => client.id));

export function isClientId(value: string): value is ClientId {
  return VALID_CLIENT_IDS.has(value);
}

export async function runInit(options: InitOptions): Promise<number> {
  let clientIds = options.clientIds;

  if (options.isTTY && !options.agent) {
    options.stdout.write(renderBanner());
    options.stdout.write('\n');
  }

  if (clientIds.length === 0) {
    const detections = detectClients(options.cwd, options.homeDir);
    if (!options.isTTY || options.agent) {
      options.stdout.write(`${formatInitOutcome({ mode: 'detect', detections }, options.agent)}\n`);
      return 0;
    }
    clientIds = await selectClients(detections, options.stdin, options.stdout);
    if (clientIds.length === 0) {
      options.stdout.write(`${formatInitOutcome({ mode: 'no-selection' }, options.agent)}\n`);
      return 0;
    }
  }

  const plan = buildPlan(clientIds, options.cwd, options.includePublic);

  if (options.dryRun) {
    options.stdout.write(`${formatInitOutcome({ mode: 'dry-run', plan }, options.agent)}\n`);
    return 0;
  }

  if (!options.yes) {
    if (options.agent || !options.isTTY) {
      options.stdout.write(`${formatInitOutcome({ mode: 'awaiting-approval', plan }, options.agent)}\n`);
      return 0;
    }
    options.stdout.write(`${formatInitOutcome({ mode: 'dry-run', plan }, options.agent)}\n\n`);
    const approved = await confirm('Apply this plan?', options.stdin, options.stdout);
    if (!approved) {
      options.stdout.write(`${formatInitOutcome({ mode: 'not-approved', plan }, options.agent)}\n`);
      return 0;
    }
  }

  const existingReceipt = readReceipt(options.cwd);

  const { results, receiptEntries } = applyPlan(plan);

  if (receiptEntries.length > 0) {
    try {
      writeReceipt(options.cwd, mergeReceiptEntries(existingReceipt, receiptEntries));
    } catch (error) {
      const receiptWriteError = error instanceof Error ? error.message : String(error);
      const undone = undoEntries(receiptEntries);
      const outcome: InitOutcome = { mode: 'rolled-back', plan, receiptWriteError, undone };
      options.stdout.write(`${formatInitOutcome(outcome, options.agent)}\n`);
      return 1;
    }
  }
  const outcome: InitOutcome = { mode: 'applied', plan, results };
  options.stdout.write(`${formatInitOutcome(outcome, options.agent)}\n`);
  return 0;
}

export function defaultHomeDir(): string {
  return os.homedir();
}
