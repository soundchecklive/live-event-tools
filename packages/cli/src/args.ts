export interface ParsedArgs {
  client: string[];
  dryRun: boolean;
  yes: boolean;
  agent?: string;
  includePublic: boolean;
  city?: string;
  apiUrl?: string;
  mcpUrl?: string;
  search?: string;
  readOnly: boolean;
  raw: boolean;
  timeout?: string;
  input?: string;
  inputFile?: string;
  data?: string;
  dataFile?: string;
  query: string[];
  header: string[];
  envFile?: string;
  noOpen: boolean;
  help: boolean;
  positionals: string[];
}

export function parseArgs(args: string[]): ParsedArgs {
  const result: ParsedArgs = {
    client: [],
    dryRun: false,
    yes: false,
    includePublic: false,
    readOnly: false,
    raw: false,
    query: [],
    header: [],
    noOpen: false,
    help: false,
    positionals: [],
  };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--client') {
      const value = args[i + 1];
      if (value === undefined) throw new Error('--client needs a value');
      result.client.push(...value.split(',').map((part) => part.trim()).filter(Boolean));
      i += 1;
    } else if (arg === '--agent') {
      const value = args[i + 1];
      if (value === undefined) throw new Error('--agent needs a value (json or markdown)');
      result.agent = value;
      i += 1;
    } else if (arg === '--city') {
      const value = args[i + 1];
      if (value === undefined) throw new Error('--city needs a value');
      result.city = value;
      i += 1;
    } else if (arg === '--api-url') {
      const value = args[i + 1];
      if (value === undefined) throw new Error('--api-url needs a value');
      result.apiUrl = value;
      i += 1;
    } else if (arg === '--mcp-url') {
      const value = args[i + 1];
      if (value === undefined) throw new Error('--mcp-url needs a value');
      result.mcpUrl = value;
      i += 1;
    } else if (arg === '--search') {
      const value = args[i + 1];
      if (value === undefined) throw new Error('--search needs a value');
      result.search = value;
      i += 1;
    } else if (arg === '--input') {
      const value = args[i + 1];
      if (value === undefined) throw new Error('--input needs a value');
      result.input = value;
      i += 1;
    } else if (arg === '--input-file') {
      const value = args[i + 1];
      if (value === undefined) throw new Error('--input-file needs a value');
      result.inputFile = value;
      i += 1;
    } else if (arg === '--data') {
      const value = args[i + 1];
      if (value === undefined) throw new Error('--data needs a value');
      result.data = value;
      i += 1;
    } else if (arg === '--data-file') {
      const value = args[i + 1];
      if (value === undefined) throw new Error('--data-file needs a value');
      result.dataFile = value;
      i += 1;
    } else if (arg === '--query') {
      const value = args[i + 1];
      if (value === undefined) throw new Error('--query needs a value');
      result.query.push(value);
      i += 1;
    } else if (arg === '--header') {
      const value = args[i + 1];
      if (value === undefined) throw new Error('--header needs a value');
      result.header.push(value);
      i += 1;
    } else if (arg === '--env-file') {
      const value = args[i + 1];
      if (value === undefined) throw new Error('--env-file needs a value');
      result.envFile = value;
      i += 1;
    } else if (arg === '--read-only') {
      result.readOnly = true;
    } else if (arg === '--raw') {
      result.raw = true;
    } else if (arg === '--timeout') {
      const value = args[i + 1];
      if (value === undefined) throw new Error('--timeout needs a value in milliseconds');
      result.timeout = value;
      i += 1;
    } else if (arg === '--dry-run') {
      result.dryRun = true;
    } else if (arg === '--yes' || arg === '-y') {
      result.yes = true;
    } else if (arg === '--public') {
      result.includePublic = true;
    } else if (arg === '--no-open') {
      result.noOpen = true;
    } else if (arg === '--help' || arg === '-h') {
      result.help = true;
    } else if (arg?.startsWith('-')) {
      throw new Error(`unknown flag: ${arg}`);
    } else if (arg !== undefined) {
      result.positionals.push(arg);
    }
  }
  return result;
}
