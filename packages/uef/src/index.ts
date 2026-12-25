export {
  getUefExamples,
  getUefJsonSchema,
  getUefSchemaPackage,
  MAX_VALIDATE_UEF_BYTES,
  UEF_DOCS_URL,
  UEF_SCHEMA_VERSION,
  validateUef,
  type UefSchemaPackage,
  type UefValidationError,
  type UefValidationSeverity,
  type ValidateUefResult,
} from './uef/index.js';
export {
  resolveImportOrgRole,
  type ImportOrgRole,
  type ImportOrgRoleResolution,
} from './uef/roles.js';
export {
  isUefIanaTimeZone,
  uefOptionAlias,
  type UefOptionAlias,
  type UefRuleProblem,
} from './uef/rules.js';
export {
  UEF_DOCUMENT_ANY_OF,
  UEF_DOCUMENT_COLLECTIONS,
  UEF_DOCUMENT_FIELDS,
  UEF_VOCABULARIES,
  type UefDocumentAnyOf,
  type UefDocumentCollection,
  type UefDocumentField,
} from './uef/version.js';
export type { JsonObject, RawJson } from './shared/parseBoundaryTypes.js';
