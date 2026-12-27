export const MEMBER_MCP_URL = 'https://mcp.soundchecklive.io/mcp';
export const PUBLIC_MCP_URL = 'https://mcp.soundchecklive.io/public/mcp';
export const MEMBER_SERVER_NAME = 'soundcheck';
export const PUBLIC_SERVER_NAME = 'soundcheck-public';
export const SKILL_DOCS_URL = 'https://docs.soundchecklive.io';
export const SKILL_NAME = 'soundcheck-live';
export const SKILL_INSTALL_COMMAND = `npx skills add ${SKILL_DOCS_URL} --skill ${SKILL_NAME}`;
export const SKILL_INSTALL_NOTE =
  'This installs a thin bundled setup skill pointing at a keyless first call. For the full, upstream skill, run the command above.';
export const API_KEY_GUIDANCE =
  'init never reads, prints, requests or stores an API key; it only ever writes MCP server addresses. If something needs SOUNDCHECK_API_KEY, run `soundchecklive login`, use your existing value, or create one in the app under Settings -> Security -> API keys.';
export const RECEIPT_RELATIVE_PATH = '.soundchecklive/cli-receipt.json';
export const RECEIPT_VERSION = 1;

export {
  DEFAULT_API_URL,
  DIRECTORY_CITIES_PATH,
  directoryCityPath,
  AGENT_CLAIM_START_PATH,
  AGENT_CLAIM_POLL_PATH,
} from './generated/apiClient.generated.ts';
export const API_URL_ENV_VAR = 'SOUNDCHECK_API_URL';
export const MCP_URL_ENV_VAR = 'SOUNDCHECK_MCP_URL';
export const DIRECTORY_REQUEST_TIMEOUT_MS = 10_000;
export const MCP_REQUEST_TIMEOUT_MS = 30_000;
export const API_REQUEST_TIMEOUT_MS = 30_000;
export const MAX_CLI_INPUT_BYTES = 1_048_576;

export const AGENT_CLAIM_CLIENT_NAME = 'soundchecklive-cli';
export const AGENT_CLAIM_REQUEST_TIMEOUT_MS = 10_000;
export const CREDENTIALS_RELATIVE_PATH = '.config/soundcheck/credentials.json';
export const API_KEY_ENV_VAR = 'SOUNDCHECK_API_KEY';

export const AGENT_SESSION_EXAMPLE =
  'Using the Soundcheck public directory (no key needed), list venues in Austin, TX and summarize capacity.';
export const AGENT_SESSION_EXAMPLE_CITY_KEY = 'austin--tx--us';
export const AGENT_SESSION_EXAMPLE_COMMAND = `soundcheck directory venues --city ${AGENT_SESSION_EXAMPLE_CITY_KEY}`;
