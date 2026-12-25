export interface Source {
  ref: string;
  file: string;
  branch: string;
  label: string;
  note?: string;
  backendSource?: string;
}

export const SOURCES: Record<string, Source>;
export const SERVER_URL_SOURCE: string;
export const SCHEMA_TS_NAMES: Record<string, string>;
export const SCHEMA_FIELD_ALLOWLIST: Record<string, string[]>;

export interface OperationConfig {
  operationId: string;
  source: string;
  pathExportName?: string;
  pathBuilderName?: string;
  pathParams?: string[];
  requestBuilderName: string;
  requestInterfaceName: string;
  requestBody?: { tsName: string; fieldAllowlist?: string[]; opaqueFields?: string[] };
  response?: { tsName: string; fieldAllowlist?: string[]; opaqueFields?: string[] };
}

export const OPERATIONS: OperationConfig[];
