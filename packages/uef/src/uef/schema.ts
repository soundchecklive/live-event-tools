import type { JsonObject } from '../shared/parseBoundaryTypes.js';
import { UEF_DOCUMENT_SCHEMA } from './generated/ontology.js';

export function getUefJsonSchema(): JsonObject {
  return structuredClone(UEF_DOCUMENT_SCHEMA);
}
