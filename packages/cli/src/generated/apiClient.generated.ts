// GENERATED FILE -- DO NOT EDIT BY HAND.
//
// To change an operation: edit extract-config.mjs. If you bumped a ref, run
// `npm run refresh:api-client-fixtures` (needs git history for that ref) to
// update openapi/fixtures/*.json. Then run `npm run extract:api-client-spec`
// (offline, reads those fixtures) and `npm run generate:api-client` (turns
// that into this file). Commit the fixtures, pinned-operations.json, and this
// file together.
// pinned-operations.json sha256: 90481d549afa6b7ddbce732a5573460252b92396673e6a5da82a94ce6b7501b5

export const DEFAULT_API_URL = "https://api.soundchecklive.io";

export interface DirectoryCity {
  city_key: string;
  city: string;
  region: string | null;
  country: string | null;
  venue_count: number;
}

export interface DirectoryVenueSummary {
  id: string;
  name: string;
  venue_type: string | null;
  capacity: number | null;
}

export interface PolledApiKey {
  id: string;
  name: string;
  access: "READ_ONLY" | "READ_WRITE";
}

// v1PublicDirectoryCitiesList: GET /api/v1/public/directory/cities
export const DIRECTORY_CITIES_PATH = "/api/v1/public/directory/cities";
export interface DirectoryCitiesListRequest {
  method: "GET";
  path: string;
}
export function buildDirectoryCitiesListRequest(): DirectoryCitiesListRequest {
  return { method: "GET", path: DIRECTORY_CITIES_PATH };
}
export interface DirectoryCitiesResponseBody {
  cities: Array<DirectoryCity>;
}

// v1PublicDirectoryCitiesDetail: GET /api/v1/public/directory/cities/{cityKey}
export function directoryCityPath(cityKey: string): string {
  return `/api/v1/public/directory/cities/${encodeURIComponent(cityKey)}`;
}
export interface DirectoryCityDetailRequest {
  method: "GET";
  path: string;
}
export function buildDirectoryCityDetailRequest(cityKey: string): DirectoryCityDetailRequest {
  return { method: "GET", path: directoryCityPath(cityKey) };
}
export interface DirectoryCityResponseBody {
  city: DirectoryCity;
  venues: Array<DirectoryVenueSummary>;
  hotels: Array<unknown>;
}

// v1AgentClaimsCreate: POST /api/v1/agent-claims
export const AGENT_CLAIM_START_PATH = "/api/v1/agent-claims";
export interface StartAgentClaimRequestBody {
  key_name?: string;
  client_name?: string;
  access?: "READ_ONLY" | "READ_WRITE";
}

export interface AgentClaimsCreateRequest {
  method: "POST";
  path: string;
  body: string;
}
export function buildAgentClaimsCreateRequest(body: StartAgentClaimRequestBody): AgentClaimsCreateRequest {
  return { method: "POST", path: AGENT_CLAIM_START_PATH, body: JSON.stringify(body) };
}
export interface StartAgentClaimResponseBody {
  claim_token: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
}

// v1AgentClaimsTokenCreate: POST /api/v1/agent-claims/token
export const AGENT_CLAIM_POLL_PATH = "/api/v1/agent-claims/token";
export interface PollAgentClaimRequestBody {
  claim_token: string;
}

export interface AgentClaimsTokenCreateRequest {
  method: "POST";
  path: string;
  body: string;
}
export function buildAgentClaimsTokenCreateRequest(body: PollAgentClaimRequestBody): AgentClaimsTokenCreateRequest {
  return { method: "POST", path: AGENT_CLAIM_POLL_PATH, body: JSON.stringify(body) };
}
export interface PollAgentClaimResponseBody {
  api_key: PolledApiKey;
  secret: string;
}
