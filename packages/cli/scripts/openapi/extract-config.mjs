export const SOURCES = {
  directory: {
    ref: '6d45f3341878cfa43a363968558929fa56d65fa0',
    file: 'docs/openapi/soundcheck.json',
    branch: 'dev (already merged)',
    label: 'public directory: list/detail cities',
    backendSource: 'api-events/src/systems/public-directory/endpoints/publicDirectoryEndpoints.ts',
  },
  agentClaims: {
    ref: '021463a52740730ae1c664d82a50253ef4e16b29',
    file: 'docs/openapi/soundcheck.json',
    branch: 'main',
    label: 'agent-claims: start/poll (device-code-style login)',
    backendSource:
      'api-events/src/systems/agent-claims/endpoints/agentClaimEndpoints.ts, agentClaimsOpenapi.ts',
  },
  server: {
    ref: 'b8f707c97077d306f5bf48ac529dc7d804ef8f38',
    file: 'docs/openapi/public.json',
    branch: 'dev (already merged)',
    label: 'production API host',
  },
};

export const SERVER_URL_SOURCE = 'server';

export const SCHEMA_TS_NAMES = {
  'publicdirectoryv1.City': 'DirectoryCity',
  'publicdirectoryv1.VenueSummary': 'DirectoryVenueSummary',
  'agentclaimsv1.PolledApiKey': 'PolledApiKey',
};

export const SCHEMA_FIELD_ALLOWLIST = {
  DirectoryCity: ['city_key', 'city', 'region', 'country', 'venue_count'],
  DirectoryVenueSummary: ['id', 'name', 'venue_type', 'capacity'],
};

export const OPERATIONS = [
  {
    operationId: 'v1PublicDirectoryCitiesList',
    source: 'directory',
    pathExportName: 'DIRECTORY_CITIES_PATH',
    requestBuilderName: 'buildDirectoryCitiesListRequest',
    requestInterfaceName: 'DirectoryCitiesListRequest',
    response: { tsName: 'DirectoryCitiesResponseBody' },
  },
  {
    operationId: 'v1PublicDirectoryCitiesDetail',
    source: 'directory',
    pathBuilderName: 'directoryCityPath',
    pathParams: ['cityKey'],
    requestBuilderName: 'buildDirectoryCityDetailRequest',
    requestInterfaceName: 'DirectoryCityDetailRequest',
    response: {
      tsName: 'DirectoryCityResponseBody',
      fieldAllowlist: ['city', 'venues', 'hotels'],
      opaqueFields: ['hotels'],
    },
  },
  {
    operationId: 'v1AgentClaimsCreate',
    source: 'agentClaims',
    pathExportName: 'AGENT_CLAIM_START_PATH',
    requestBuilderName: 'buildAgentClaimsCreateRequest',
    requestInterfaceName: 'AgentClaimsCreateRequest',
    requestBody: { tsName: 'StartAgentClaimRequestBody' },
    response: { tsName: 'StartAgentClaimResponseBody' },
  },
  {
    operationId: 'v1AgentClaimsTokenCreate',
    source: 'agentClaims',
    pathExportName: 'AGENT_CLAIM_POLL_PATH',
    requestBuilderName: 'buildAgentClaimsTokenCreateRequest',
    requestInterfaceName: 'AgentClaimsTokenCreateRequest',
    requestBody: { tsName: 'PollAgentClaimRequestBody' },
    response: { tsName: 'PollAgentClaimResponseBody' },
  },
];
