import { parseArgs } from './args.ts';
import { CLIENTS } from './clients.ts';
import { runApiCommand } from './commands/api.ts';
import { runAuthStatusCommand, runLogoutCommand } from './commands/auth.ts';
import { runDirectoryCitiesCommand, runDirectoryVenuesCommand } from './commands/directory.ts';
import { runLoginCommand } from './commands/login.ts';
import {
  runToolsCallCommand,
  runToolsListCommand,
  runToolsSchemaCommand,
} from './commands/tools.ts';
import type { AgentClaimFetch } from './agentClaims.ts';
import type { ApiFetchLike } from './apiRequest.ts';
import { bestEffortOpenInBrowser } from './browser.ts';
import type { DirectoryFetch } from './directory.ts';
import type { McpFetchLike } from './mcpClient.ts';
import { resolveApiUrl, API_URL_ENV_VAR, MCP_URL_ENV_VAR } from './urls.ts';
import type { AgentFormat, ClientId } from './types.ts';

const CLIENT_IDS_LIST = CLIENTS.map((client) => client.id).join('|');
const VALID_CLIENT_IDS = new Set<string>(CLIENTS.map((client) => client.id));

const HELP = `soundchecklive (alias: soundcheck) - set up coding agents, run Soundcheck MCP tools and API calls, browse the public directory

Usage:
  soundchecklive init [--client <${CLIENT_IDS_LIST}>] [--public] [--dry-run] [--yes] [--agent <json|markdown>]
  soundchecklive doctor [--agent <json|markdown>]
  soundchecklive undo
  soundchecklive init undo
  soundchecklive login [--api-url <url>] [--env-file <path>] [--no-open] [--agent <json|markdown>]
  soundchecklive logout [--agent <json|markdown>]
  soundchecklive auth status [--api-url <url>] [--mcp-url <url>] [--agent <json|markdown>]
  soundchecklive auth logout [--agent <json|markdown>]
  soundchecklive tools list [--public] [--search <query>] [--read-only] [--raw] [--timeout <ms>] [--api-url <url>] [--mcp-url <url>] [--agent <json|markdown>]
  soundchecklive tools schema <tool-name> [--public] [--raw] [--timeout <ms>] [--api-url <url>] [--mcp-url <url>] [--agent <json|markdown>]
  soundchecklive tools call <tool-name> [--input <json> | --input-file <path|->] [--public] [--raw] [--timeout <ms>] [--api-url <url>] [--mcp-url <url>] [--agent <json|markdown>]
  soundchecklive call <tool-name> [--input <json> | --input-file <path|->] [--public] [--raw] [--timeout <ms>] [--api-url <url>] [--mcp-url <url>] [--agent <json|markdown>]
  soundchecklive api <GET|POST|PUT|PATCH|DELETE> <path> [--query <k=v>]... [--header <Name: Value>]... [--data <json> | --data-file <path|->] [--public] [--raw] [--timeout <ms>] [--api-url <url>] [--agent <json|markdown>]
  soundchecklive directory cities [--api-url <url>] [--agent <json|markdown>]
  soundchecklive directory venues --city <key> [--api-url <url>] [--agent <json|markdown>]

init with no --client detects installed clients and, in a terminal, asks which to configure.
--dry-run always prints the plan and writes nothing. --yes applies the exact plan shown.
undo removes only what a prior init wrote, and leaves any other edits to the same files alone.
tools list / schema / call (and shorthand "call") talk directly to Soundcheck MCP over Streamable
HTTP using SOUNDCHECK_API_KEY (or ~/.config/soundcheck/credentials.json from "login"), or anonymously
with --public.
api sends authenticated REST requests against the Soundcheck API (paths must start with "/"), or
anonymously with --public.
--raw prints unwrapped JSON payloads directly for piping to jq or scripts.
--timeout <ms> overrides the request timeout (1000..120000 ms).
directory cities / venues call the public directory API; no key is needed or ever sent.
login starts a browser-approval key claim, shows the code to approve it with, and waits for it;
the approved key is saved locally (never printed) to ~/.config/soundcheck/credentials.json, or to
--env-file <path> if given. --no-open skips auto-opening a browser even in a terminal.
--api-url (or ${API_URL_ENV_VAR}) overrides the API host; --mcp-url (or ${MCP_URL_ENV_VAR}) overrides
the MCP endpoint. Defaults: https://api.soundchecklive.io and https://mcp.soundchecklive.io/mcp.
`;

function parseAgent(value: string | undefined): AgentFormat | undefined {
  if (value === undefined) return undefined;
  if (value === 'json' || value === 'markdown') return value;
  throw new Error(`--agent must be "json" or "markdown" (got "${value}")`);
}

function parseTimeoutMs(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value)) {
    throw new Error(`--timeout must be an integer between 1000 and 120000 (got "${value}")`);
  }
  const ms = Number(value);
  if (!Number.isSafeInteger(ms) || ms < 1000 || ms > 120_000) {
    throw new Error(`--timeout must be between 1000 and 120000 ms (got "${value}")`);
  }
  return ms;
}

function parseClientIds(values: string[]): ClientId[] {
  return values.map((value) => {
    if (!VALID_CLIENT_IDS.has(value)) {
      throw new Error(`unknown client "${value}" (expected one of: ${CLIENT_IDS_LIST})`);
    }
    return value as ClientId;
  });
}

export interface CliIO {
  cwd: string;
  homeDir: string;
  isTTY: boolean;
  stdin: NodeJS.ReadableStream;
  stdout: NodeJS.WritableStream;
  stderr: NodeJS.WritableStream;
  fetchImpl: typeof fetch;
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
}

export async function run(argv: string[], io: CliIO): Promise<number> {
  const [command, ...rest] = argv;
  try {
    if (command === undefined || command === '--help' || command === '-h') {
      io.stdout.write(HELP);
      return 0;
    }
    if (command === 'undo') {
      const parsed = parseArgs(rest);
      if (parsed.help) {
        io.stdout.write(HELP);
        return 0;
      }
      if (parsed.dryRun) {
        io.stderr.write(renderError('--dry-run is not supported for undo', rest));
        return 2;
      }
      const { runUndoCommand } = await import('./commands/undo.ts');
      return runUndoCommand({ cwd: io.cwd, agent: parseAgent(parsed.agent), stdout: io.stdout });
    }
    if (command === 'init') {
      if (rest[0] === 'undo') {
        const parsed = parseArgs(rest.slice(1));
        if (parsed.help) {
          io.stdout.write(HELP);
          return 0;
        }
        if (parsed.dryRun) {
          io.stderr.write(renderError('--dry-run is not supported for init undo', rest.slice(1)));
          return 2;
        }
        const { runUndoCommand } = await import('./commands/undo.ts');
        return runUndoCommand({ cwd: io.cwd, agent: parseAgent(parsed.agent), stdout: io.stdout });
      }
      const parsed = parseArgs(rest);
      if (parsed.help) {
        io.stdout.write(HELP);
        return 0;
      }
      const { runInit } = await import('./commands/init.ts');
      return runInit({
        clientIds: parseClientIds(parsed.client),
        dryRun: parsed.dryRun,
        yes: parsed.yes,
        includePublic: parsed.includePublic,
        agent: parseAgent(parsed.agent),
        cwd: io.cwd,
        homeDir: io.homeDir,
        isTTY: io.isTTY,
        stdin: io.stdin,
        stdout: io.stdout,
      });
    }
    if (command === 'doctor') {
      const parsed = parseArgs(rest);
      if (parsed.help) {
        io.stdout.write(HELP);
        return 0;
      }
      if (parsed.dryRun) {
        io.stderr.write(renderError('--dry-run is not supported for doctor', rest));
        return 2;
      }
      const { runDoctorCommand } = await import('./commands/doctor.ts');
      return await runDoctorCommand({ cwd: io.cwd, agent: parseAgent(parsed.agent), stdout: io.stdout, fetchImpl: io.fetchImpl });
    }
    if (command === 'login') {
      const parsed = parseArgs(rest);
      if (parsed.help) {
        io.stdout.write(HELP);
        return 0;
      }
      if (parsed.dryRun) {
        io.stderr.write(renderError('--dry-run is not supported for login', rest));
        return 2;
      }
      const apiUrl = resolveApiUrl({ flag: parsed.apiUrl, env: io.env?.[API_URL_ENV_VAR] });
      return await runLoginCommand({
        agent: parseAgent(parsed.agent),
        stdout: io.stdout,
        stderr: io.stderr,
        fetchImpl: io.fetchImpl as AgentClaimFetch,
        apiUrl,
        homeDir: io.homeDir,
        isTTY: io.isTTY,
        noOpen: parsed.noOpen,
        envFile: parsed.envFile,
        openBrowser: bestEffortOpenInBrowser,
        signal: io.signal,
      });
    }
    if (command === 'logout') {
      const parsed = parseArgs(rest);
      if (parsed.help) {
        io.stdout.write(HELP);
        return 0;
      }
      if (parsed.dryRun) {
        io.stderr.write(renderError('--dry-run is not supported for logout', rest));
        return 2;
      }
      return runLogoutCommand({
        homeDir: io.homeDir,
        env: io.env,
        agent: parseAgent(parsed.agent),
        stdout: io.stdout,
      });
    }
    if (command === 'auth') {
      const [subcommand, ...authRest] = rest;
      const parsed = parseArgs(authRest);
      if (parsed.help || subcommand === '--help' || subcommand === '-h') {
        io.stdout.write(HELP);
        return 0;
      }
      if (parsed.dryRun) {
        io.stderr.write(renderError('--dry-run is not supported for auth', authRest));
        return 2;
      }
      if (subcommand === 'status') {
        return runAuthStatusCommand({
          homeDir: io.homeDir,
          env: io.env,
          apiUrlFlag: parsed.apiUrl,
          mcpUrlFlag: parsed.mcpUrl,
          agent: parseAgent(parsed.agent),
          stdout: io.stdout,
        });
      }
      if (subcommand === 'logout') {
        return runLogoutCommand({
          homeDir: io.homeDir,
          env: io.env,
          agent: parseAgent(parsed.agent),
          stdout: io.stdout,
        });
      }
      io.stderr.write(renderError(`unknown auth subcommand: ${subcommand ?? ''}`, authRest));
      return 2;
    }
    if (command === 'tools') {
      const [subcommand, ...toolsRest] = rest;
      const parsed = parseArgs(toolsRest);
      if (parsed.help || subcommand === '--help' || subcommand === '-h') {
        io.stdout.write(HELP);
        return 0;
      }
      let timeoutMs: number | undefined;
      try {
        timeoutMs = parseTimeoutMs(parsed.timeout);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        io.stderr.write(renderError(message, toolsRest));
        return 2;
      }
      const toolsOptions = {
        homeDir: io.homeDir,
        env: io.env,
        includePublic: parsed.includePublic,
        search: parsed.search,
        readOnly: parsed.readOnly,
        raw: parsed.raw,
        dryRun: parsed.dryRun,
        timeoutMs,
        toolName: parsed.positionals[0],
        input: parsed.input,
        inputFile: parsed.inputFile,
        apiUrlFlag: parsed.apiUrl,
        mcpUrlFlag: parsed.mcpUrl,
        agent: parseAgent(parsed.agent),
        stdin: io.stdin,
        stdout: io.stdout,
        fetchImpl: io.fetchImpl as McpFetchLike,
        signal: io.signal,
      };
      if (subcommand === 'list') {
        if (parsed.dryRun) {
          io.stderr.write(renderError('--dry-run is only supported for write-capable commands (call, tools call, api)', toolsRest));
          return 2;
        }
        return await runToolsListCommand(toolsOptions);
      }
      if (subcommand === 'schema') {
        if (parsed.dryRun) {
          io.stderr.write(renderError('--dry-run is only supported for write-capable commands (call, tools call, api)', toolsRest));
          return 2;
        }
        return await runToolsSchemaCommand(toolsOptions);
      }
      if (subcommand === 'call') return await runToolsCallCommand(toolsOptions);
      io.stderr.write(renderError(`unknown tools subcommand: ${subcommand ?? ''}`, toolsRest));
      return 2;
    }
    if (command === 'call') {
      const parsed = parseArgs(rest);
      if (parsed.help) {
        io.stdout.write(HELP);
        return 0;
      }
      let timeoutMs: number | undefined;
      try {
        timeoutMs = parseTimeoutMs(parsed.timeout);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        io.stderr.write(renderError(message, rest));
        return 2;
      }
      return await runToolsCallCommand({
        homeDir: io.homeDir,
        env: io.env,
        includePublic: parsed.includePublic,
        search: parsed.search,
        readOnly: parsed.readOnly,
        raw: parsed.raw,
        dryRun: parsed.dryRun,
        timeoutMs,
        toolName: parsed.positionals[0],
        input: parsed.input,
        inputFile: parsed.inputFile,
        apiUrlFlag: parsed.apiUrl,
        mcpUrlFlag: parsed.mcpUrl,
        agent: parseAgent(parsed.agent),
        stdin: io.stdin,
        stdout: io.stdout,
        fetchImpl: io.fetchImpl as McpFetchLike,
        signal: io.signal,
      });
    }
    if (command === 'api') {
      const parsed = parseArgs(rest);
      if (parsed.help) {
        io.stdout.write(HELP);
        return 0;
      }
      let timeoutMs: number | undefined;
      try {
        timeoutMs = parseTimeoutMs(parsed.timeout);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        io.stderr.write(renderError(message, rest));
        return 2;
      }
      return await runApiCommand({
        homeDir: io.homeDir,
        env: io.env,
        includePublic: parsed.includePublic,
        raw: parsed.raw,
        dryRun: parsed.dryRun,
        timeoutMs,
        method: parsed.positionals[0],
        path: parsed.positionals[1],
        query: parsed.query,
        headers: parsed.header,
        data: parsed.data,
        dataFile: parsed.dataFile,
        apiUrlFlag: parsed.apiUrl,
        agent: parseAgent(parsed.agent),
        stdin: io.stdin,
        stdout: io.stdout,
        fetchImpl: io.fetchImpl as ApiFetchLike,
        signal: io.signal,
      });
    }
    if (command === 'directory') {
      const [subcommand, ...directoryRest] = rest;
      const parsed = parseArgs(directoryRest);
      if (parsed.help || subcommand === '--help' || subcommand === '-h') {
        io.stdout.write(HELP);
        return 0;
      }
      if (parsed.dryRun) {
        io.stderr.write(renderError('--dry-run is not supported for directory', directoryRest));
        return 2;
      }
      const apiUrl = resolveApiUrl({ flag: parsed.apiUrl, env: io.env?.[API_URL_ENV_VAR] });
      const directoryOptions = {
        city: parsed.city,
        agent: parseAgent(parsed.agent),
        apiUrl,
        stdout: io.stdout,
        fetchImpl: io.fetchImpl as DirectoryFetch,
      };
      if (subcommand === 'cities') return await runDirectoryCitiesCommand(directoryOptions);
      if (subcommand === 'venues') return await runDirectoryVenuesCommand(directoryOptions);
      io.stderr.write(renderError(`unknown directory subcommand: ${subcommand ?? ''}`, directoryRest));
      return 2;
    }
    const message = `unknown command: ${command}`;
    io.stderr.write(renderError(message, rest));
    return 2;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    io.stderr.write(renderError(message, rest));
    return 1;
  }
}

function renderError(message: string, rest: string[]): string {
  let agent: AgentFormat | undefined;
  try {
    agent = parseAgent(parseArgs(rest).agent);
  } catch {
    agent = undefined;
  }
  if (agent === 'json') return `${JSON.stringify({ command: 'error', error: message }, null, 2)}\n`;
  if (agent === 'markdown') return `# Soundcheck CLI error\n\n${message}\n`;
  return `${message}\n`;
}
