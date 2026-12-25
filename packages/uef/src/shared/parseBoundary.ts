import type { JsonObject, RawJson } from './parseBoundaryTypes.js';

export function isJsonObject(value: RawJson): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseJsonObject(value: RawJson): JsonObject | undefined {
  if (!isJsonObject(value)) {
    return undefined;
  }
  return value as JsonObject;
}

export function emptyJsonObject(): JsonObject {
  const empty: JsonObject = {};
  return empty;
}

export function parseJsonObjectOrEmpty(value: RawJson): JsonObject {
  return parseJsonObject(value) ?? emptyJsonObject();
}

export function parseJsonText(text: string): RawJson {
  return JSON.parse(text);
}
