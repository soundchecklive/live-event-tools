export type PinnedSchema =
  | { $ref: string }
  | { type: 'array'; items: PinnedSchema }
  | { type: 'object'; required: string[]; properties: Record<string, PinnedSchema> }
  | { type: 'string' | 'number' | 'integer' | 'boolean' | 'unknown'; enum?: string[]; nullable?: boolean };

export interface PinnedObjectSchema {
  type: 'object';
  required: string[];
  properties: Record<string, PinnedSchema>;
}

export interface PinnedSpec {
  'x-provenance': {
    extractedWith: string;
    note: string;
    sources: Array<{
      label?: string;
      file: string;
      ref: string;
      branch?: string;
      note?: string;
      backendSource?: string;
      operationIds?: string[];
    }>;
  };
  server: { url: string };
  components: Record<string, PinnedObjectSchema>;
  operations: Array<{
    operationId: string;
    method: string;
    path: string;
    pathExportName?: string;
    pathBuilderName?: string;
    pathParams?: string[];
    requestBuilderName: string;
    requestInterfaceName: string;
    requestBody?: { tsName: string; schema: PinnedObjectSchema };
    response?: { tsName: string; schema: PinnedObjectSchema };
  }>;
}

export const ROOT: string;
export const PINNED_PATH: string;
export const OUTPUT_PATH: string;

export function loadPinnedSpec(pinnedPath?: string): PinnedSpec;
export function generateSource(spec: PinnedSpec): string;
export function writeGenerated(outputPath?: string, pinnedPath?: string): string;
export function checkFresh(
  outputPath?: string,
  pinnedPath?: string
): { fresh: string; committed: string | null; isFresh: boolean };
