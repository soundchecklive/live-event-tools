import type { AgentClaimFetch, PollAgentClaimData, StartAgentClaimData } from '../agentClaims.ts';
import { pollAgentClaim, startAgentClaim } from '../agentClaims.ts';
import { defaultCredentialsPath, saveCredentialsEnvFile, saveCredentialsJson, UnsafeCredentialsPathError } from '../credentials.ts';
import { isSafeToOpen } from '../urls.ts';
import type { AgentFormat } from '../types.ts';

export interface LoginOptions {
  agent?: AgentFormat | undefined;
  stdout: NodeJS.WritableStream;
  stderr: NodeJS.WritableStream;
  fetchImpl: AgentClaimFetch;
  apiUrl: string;
  homeDir: string;
  isTTY: boolean;
  noOpen?: boolean | undefined;
  envFile?: string | undefined;
  openBrowser?: ((url: string) => boolean) | undefined;
  sleep?: ((ms: number, signal?: AbortSignal) => Promise<void>) | undefined;
  now?: (() => number) | undefined;
  signal?: AbortSignal | undefined;
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
  });
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;
function sanitizeForTerminal(value: string): string {
  return value.replace(CONTROL_CHARS, '').trim();
}

type LoginResult =
  | { ok: true; apiKey: { id: string; name: string; access: string }; savedTo: string }
  | { ok: false; reason: 'denied' | 'expired' | 'canceled' | 'rate_limited' | 'error'; message: string };

function writeDoc(stdout: NodeJS.WritableStream, agent: AgentFormat | undefined, heading: string, value: Record<string, unknown>): void {
  if (agent === 'json') {
    stdout.write(`${JSON.stringify({ command: 'login', ...value }, null, 2)}\n`);
    return;
  }
  if (agent === 'markdown') {
    stdout.write(`# ${heading}\n\n\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\`\n`);
    return;
  }
}

function writeAwaitingApprovalHuman(stdout: NodeJS.WritableStream, data: StartAgentClaimData, willOpenBrowser: boolean): void {
  const minutes = Math.max(1, Math.round(data.expiresInSeconds / 60));
  const lines = [
    'To finish logging in, open this link:',
    `  ${sanitizeForTerminal(data.verificationUri)}`,
    'and enter this code:',
    `  ${data.userCode}`,
    '',
    `This code expires in about ${minutes} minute${minutes === 1 ? '' : 's'}.`,
  ];
  if (willOpenBrowser) lines.push('Opening your browser now -- if it does not open, use the link above.');
  else lines.push('Open the link above in a browser to approve this login.');
  stdout.write(`${lines.join('\n')}\n`);
}

function writeResultHuman(stdout: NodeJS.WritableStream, result: LoginResult): void {
  if (result.ok) {
    stdout.write(
      `Logged in. Saved API key "${sanitizeForTerminal(result.apiKey.name)}" (${result.apiKey.id}, ${result.apiKey.access}) to ${result.savedTo}\n`
    );
    return;
  }
  stdout.write(`Login ${result.reason === 'canceled' ? 'canceled' : 'failed'}: ${sanitizeForTerminal(result.message)}\n`);
}

function exitCodeFor(result: LoginResult): number {
  if (result.ok) return 0;
  if (result.reason === 'canceled') return 130;
  return 1;
}

interface PollLoopResult {
  outcome: 'approved' | 'denied' | 'expired' | 'canceled' | 'timeout' | 'fatal';
  data?: PollAgentClaimData;
  message?: string;
}

const MAX_BACKOFF_MS = 60_000;

async function pollUntilResolved(
  fetchImpl: AgentClaimFetch,
  apiUrl: string,
  start: StartAgentClaimData,
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>,
  now: () => number,
  signal: AbortSignal | undefined
): Promise<PollLoopResult> {
  const deadline = now() + start.expiresInSeconds * 1000;
  let waitMs = start.intervalSeconds * 1000;
  for (;;) {
    if (signal?.aborted) return { outcome: 'canceled' };
    const remaining = deadline - now();
    if (remaining <= 0) return { outcome: 'timeout' };
    await sleep(Math.min(waitMs, remaining), signal);
    if (signal?.aborted) return { outcome: 'canceled' };
    if (now() >= deadline) return { outcome: 'timeout' };

    const outcome = await pollAgentClaim(fetchImpl, apiUrl, start.claimToken, signal);
    if (outcome.kind === 'approved') return { outcome: 'approved', data: outcome.data };
    if (outcome.kind === 'denied') return { outcome: 'denied' };
    if (outcome.kind === 'expired') return { outcome: 'expired' };
    if (outcome.kind === 'fatal') return { outcome: 'fatal', message: outcome.message };
    if (outcome.kind === 'pending') {
      waitMs = start.intervalSeconds * 1000;
      continue;
    }
    if (outcome.kind === 'slow_down' || outcome.kind === 'rate_limited') {
      waitMs = Math.min(Math.max(waitMs * 2, start.intervalSeconds * 1000), MAX_BACKOFF_MS);
      continue;
    }
    waitMs = start.intervalSeconds * 1000;
  }
}

export async function runLoginCommand(options: LoginOptions): Promise<number> {
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;
  const openBrowser = options.openBrowser;
  const noOpen = options.noOpen ?? false;

  const started = await startAgentClaim(options.fetchImpl, options.apiUrl, options.signal);
  if (started.kind !== 'started') {
    const message =
      started.kind === 'rate_limited'
        ? 'too many login attempts right now; wait a bit and try again'
        : started.kind === 'network_error'
          ? `could not reach ${options.apiUrl} (${started.message})`
          : started.message;
    const result: LoginResult = { ok: false, reason: started.kind === 'rate_limited' ? 'rate_limited' : 'error', message };
    writeDoc(options.stdout, options.agent, 'Soundcheck CLI login', { phase: 'result', ok: false, reason: result.reason, error: message });
    if (!options.agent) writeResultHuman(options.stdout, result);
    return exitCodeFor(result);
  }

  const willOpenBrowser = options.isTTY && !noOpen && isSafeToOpen(started.data.verificationUri);
  writeDoc(options.stdout, options.agent, 'Soundcheck CLI login', {
    phase: 'awaiting_approval',
    verification_uri: started.data.verificationUri,
    user_code: started.data.userCode,
    expires_in: started.data.expiresInSeconds,
    interval: started.data.intervalSeconds,
    will_open_browser: willOpenBrowser,
  });
  if (!options.agent) writeAwaitingApprovalHuman(options.stdout, started.data, willOpenBrowser);
  if (willOpenBrowser) openBrowser?.(started.data.verificationUri);

  const polled = await pollUntilResolved(options.fetchImpl, options.apiUrl, started.data, sleep, now, options.signal);

  let result: LoginResult;
  if (polled.outcome === 'approved' && polled.data) {
    try {
      const savedTo = options.envFile ? options.envFile : defaultCredentialsPath(options.homeDir);
      const saveInput = { apiKey: polled.data.secret, apiUrl: options.apiUrl };
      if (options.envFile) saveCredentialsEnvFile(options.envFile, saveInput);
      else saveCredentialsJson(savedTo, saveInput);
      result = { ok: true, apiKey: polled.data.apiKey, savedTo };
    } catch (error) {
      const message =
        error instanceof UnsafeCredentialsPathError
          ? error.message
          : `could not save the approved key (${error instanceof Error ? error.message : String(error)})`;
      result = { ok: false, reason: 'error', message };
    }
  } else if (polled.outcome === 'denied') {
    result = { ok: false, reason: 'denied', message: 'the login request was denied' };
  } else if (polled.outcome === 'expired' || polled.outcome === 'timeout') {
    result = { ok: false, reason: 'expired', message: 'the login code expired before it was approved; run login again' };
  } else if (polled.outcome === 'canceled') {
    result = { ok: false, reason: 'canceled', message: 'login canceled' };
  } else {
    result = { ok: false, reason: 'error', message: polled.message ?? 'login failed' };
  }

  writeDoc(
    options.stdout,
    options.agent,
    'Soundcheck CLI login result',
    result.ok
      ? { phase: 'result', ok: true, api_key: result.apiKey, saved_to: result.savedTo }
      : { phase: 'result', ok: false, reason: result.reason, error: result.message }
  );
  if (!options.agent) writeResultHuman(options.stdout, result);
  return exitCodeFor(result);
}
