import { ONTOLOGY_ORG_ROLE_LABELS, ONTOLOGY_VOCABULARY_LABELS } from './generated/ontology.js';

const importLabels = ONTOLOGY_VOCABULARY_LABELS.importable_org_roles;

export type ImportOrgRole = keyof typeof importLabels;

export type ImportOrgRoleResolution =
  | { kind: 'role'; role: ImportOrgRole; corrected: false; label: string }
  | {
      kind: 'role';
      role: ImportOrgRole;
      corrected: true;
      owner: boolean;
      label: string;
      message: string;
    }
  | { kind: 'unknown'; message: string };

const CLERK_ROLE_PREFIX = /^org:/;
const ROLE_SEPARATORS = /[\s\-_.]+/g;
const DEFAULT_IMPORT_ROLE: ImportOrgRole = 'MEMBER';
const OWNER_IMPORT_ROLE: ImportOrgRole = 'ADMIN';

const isImportOrgRole = (value: string): value is ImportOrgRole =>
  Object.hasOwn(importLabels, value);

interface RoleCandidate {
  role: ImportOrgRole;
  label: string;
  names: string[];
}

function normalizeRoleText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(CLERK_ROLE_PREFIX, '')
    .replace(ROLE_SEPARATORS, ' ')
    .trim();
}

function osaDistance(left: string, right: string): number {
  const cell = (row: number[], index: number): number => row[index]!;
  let beforePrevious: number[] = [];
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i++) {
    const current = [i];
    for (let j = 1; j <= right.length; j++) {
      const substitution = left.charAt(i - 1) === right.charAt(j - 1) ? 0 : 1;
      let best = Math.min(
        cell(previous, j) + 1,
        cell(current, j - 1) + 1,
        cell(previous, j - 1) + substitution
      );
      const transposed =
        i > 1 &&
        j > 1 &&
        left.charAt(i - 1) === right.charAt(j - 2) &&
        left.charAt(i - 2) === right.charAt(j - 1);
      if (transposed) best = Math.min(best, cell(beforePrevious, j - 2) + 1);
      current.push(best);
    }
    beforePrevious = previous;
    previous = current;
  }
  return cell(previous, right.length);
}

const ROLE_CANDIDATES: RoleCandidate[] = Object.keys(importLabels)
  .filter(isImportOrgRole)
  .map((role) => {
    const label = importLabels[role];
    return { role, label, names: [normalizeRoleText(role), normalizeRoleText(label)] };
  });

const IMPORTABLE_LABELS = ROLE_CANDIDATES.map((candidate) => candidate.label);

function roleList(labels: readonly string[]): string {
  const last = labels[labels.length - 1]!;
  return `${labels.slice(0, -1).join(', ')} or ${last}`;
}

function fuzzyMatches(normalized: string): RoleCandidate[] {
  const threshold = normalized.length < 5 ? 1 : 2;
  return ROLE_CANDIDATES.filter((candidate) =>
    candidate.names.some((name) => osaDistance(normalized, name) <= threshold)
  );
}

export function resolveImportOrgRole(raw: string | undefined): ImportOrgRoleResolution {
  const trimmed = (raw ?? '').trim();
  if (trimmed === '') {
    return {
      kind: 'role',
      role: DEFAULT_IMPORT_ROLE,
      corrected: false,
      label: importLabels[DEFAULT_IMPORT_ROLE],
    };
  }
  const normalized = normalizeRoleText(trimmed);
  const exact = ROLE_CANDIDATES.find((candidate) => candidate.names.includes(normalized));
  if (exact !== undefined) {
    return { kind: 'role', role: exact.role, corrected: false, label: exact.label };
  }
  const ownerLabel = ONTOLOGY_ORG_ROLE_LABELS.OWNER;
  if (normalized === normalizeRoleText(ownerLabel)) {
    const adminLabel = importLabels[OWNER_IMPORT_ROLE];
    return {
      kind: 'role',
      role: OWNER_IMPORT_ROLE,
      corrected: true,
      owner: true,
      label: adminLabel,
      message: `an ${ownerLabel} is imported as ${adminLabel}`,
    };
  }
  const close = fuzzyMatches(normalized);
  if (close.length === 1) {
    const only = close[0]!;
    return {
      kind: 'role',
      role: only.role,
      corrected: true,
      owner: false,
      label: only.label,
      message: `'${trimmed}' is read as ${only.label}`,
    };
  }
  return {
    kind: 'unknown',
    message: `unknown role '${trimmed}'; use ${roleList(IMPORTABLE_LABELS)}`,
  };
}
