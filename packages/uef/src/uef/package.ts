import type { JsonObject } from '../shared/parseBoundaryTypes.js';
import { getUefExamples } from './examples.js';
import { getUefJsonSchema } from './schema.js';
import { UEF_DOCS_URL, UEF_SCHEMA_VERSION } from './version.js';

export type UefSchemaPackage = {
  schema_version: string;
  schema: JsonObject;
  examples: JsonObject[];
  docs_url?: string;
};

export function getUefSchemaPackage(): UefSchemaPackage {
  return {
    schema_version: UEF_SCHEMA_VERSION,
    schema: getUefJsonSchema(),
    examples: getUefExamples(),
    docs_url: UEF_DOCS_URL,
  };
}
