import type { PinnedSpec } from './generate.d.mts';

export const ROOT: string;
export const PINNED_PATH: string;
export const FIXTURES_DIR: string;

export function extractPinnedSpec(): PinnedSpec;
