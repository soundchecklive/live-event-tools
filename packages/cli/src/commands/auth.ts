import { API_KEY_ENV_VAR, API_URL_ENV_VAR, MCP_URL_ENV_VAR } from '../constants.ts';
import { clearStoredCredentials, defaultCredentialsPath, loadCredentials } from '../credentials.ts';
import type { AgentFormat } from '../types.ts';
import { resolveApiUrl, resolveMcpUrl } from '../urls.ts';

export interface AuthStatusOptions {
  homeDir: string;
  env?: NodeJS.ProcessEnv | undefined;
  apiUrlFlag?: string | undefined;
  mcpUrlFlag?: string | undefined;
  agent?: AgentFormat | undefined;
  stdout: NodeJS.WritableStream;
}

export interface LogoutOptions {
  homeDir: string;
  env?: NodeJS.ProcessEnv | undefined;
  agent?: AgentFormat | undefined;
  stdout: NodeJS.WritableStream;
}

function writeDoc(
  stdout: NodeJS.WritableStream,
  command: string,
  agent: AgentFormat | undefined,
  value: Record<string, unknown>,
  humanLines: string[]
): void {
  if (agent === 'json') {
    stdout.write(`${JSON.stringify({ command, ...value }, null, 2)}\n`);
    return;
  }
  if (agent === 'markdown') {
    stdout.write(`# Soundcheck ${command}\n\n\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\`\n`);
    return;
  }
  stdout.write(`${humanLines.join('\n')}\n`);
}

export function runAuthStatusCommand(options: AuthStatusOptions): number {
  const loaded = loadCredentials({ homeDir: options.homeDir, env: options.env });
  const apiUrlEnv = options.env?.[API_URL_ENV_VAR];
  const mcpUrlEnv = options.env?.[MCP_URL_ENV_VAR];
  const apiUrl = resolveApiUrl({ flag: options.apiUrlFlag, env: apiUrlEnv, saved: loaded.apiUrl });
  const mcpUrl = resolveMcpUrl({
    flag: options.mcpUrlFlag,
    env: mcpUrlEnv,
    apiUrlFlag: options.apiUrlFlag,
    apiUrlEnv,
    savedApiUrl: loaded.apiUrl,
    isPublic: false,
  });
  const publicMcpUrl = resolveMcpUrl({
    apiUrlFlag: options.apiUrlFlag,
    apiUrlEnv,
    savedApiUrl: loaded.apiUrl,
    isPublic: true,
  });
  const authenticated = loaded.apiKey !== undefined;
  const payload: Record<string, unknown> = {
    ok: true,
    authenticated,
    source: loaded.source,
    credentialsPath: loaded.credentialsPath,
    apiUrl,
    mcpUrl,
    publicMcpUrl,
  };
  const lines = [
    `Authenticated: ${authenticated ? 'yes' : 'no'}`,
    `Credential source: ${loaded.source}`,
    `Credentials file: ${loaded.credentialsPath}`,
    `API URL: ${apiUrl}`,
    `Member MCP URL: ${mcpUrl}`,
    `Public MCP URL: ${publicMcpUrl}`,
  ];
  if (!authenticated) {
    lines.push('Run "soundcheck login" or set SOUNDCHECK_API_KEY for member tools and API calls.');
  }
  writeDoc(options.stdout, 'auth status', options.agent, payload, lines);
  return 0;
}

export function runLogoutCommand(options: LogoutOptions): number {
  const credentialsPath = defaultCredentialsPath(options.homeDir);
  const result = clearStoredCredentials(credentialsPath);
  const envStillSet =
    typeof options.env?.[API_KEY_ENV_VAR] === 'string' &&
    options.env[API_KEY_ENV_VAR].trim().length > 0;
  const payload: Record<string, unknown> = {
    ok: true,
    removed: result.removed,
    credentialsPath: result.path,
    envStillSet,
  };
  const lines = [
    result.removed
      ? `Removed stored credentials from ${result.path}.`
      : `No stored credentials found at ${result.path}.`,
  ];
  if (envStillSet) {
    lines.push(`Note: ${API_KEY_ENV_VAR} is still set in your environment.`);
  }
  writeDoc(options.stdout, 'auth logout', options.agent, payload, lines);
  return 0;
}
