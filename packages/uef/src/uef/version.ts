export {
  UEF_DOCUMENT_ANY_OF,
  UEF_DOCUMENT_COLLECTIONS,
  UEF_DOCUMENT_FIELDS,
  UEF_DOCUMENT_VERSION as UEF_SCHEMA_VERSION,
  UEF_VOCABULARIES,
  type UefDocumentAnyOf,
  type UefDocumentCollection,
  type UefDocumentField,
} from './generated/ontology.js';

export const UEF_DOCS_URL =
  'https://docs.soundchecklive.io/features/imports/universal-event-format';

export const MAX_VALIDATE_UEF_BYTES = 256 * 1024;
