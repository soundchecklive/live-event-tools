import type { JsonObject } from '../../shared/parseBoundaryTypes.js';

export type UefStandaloneError = {
  instancePath?: string;
  schemaPath?: string;
  keyword?: string;
  message?: string;
  params?: JsonObject;
};

export type UefStandaloneValidate = ((data: object) => boolean) & {
  errors?: UefStandaloneError[] | null;
};

declare const validateSchema: UefStandaloneValidate;
export default validateSchema;
