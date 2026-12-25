import { describe, expect, it } from 'vitest';

import { resolveImportOrgRole } from './roles.js';

describe('resolveImportOrgRole', () => {
  it.each([
    ['an absent role', undefined, 'MEMBER', 'Member'],
    ['an empty role', '', 'MEMBER', 'Member'],
    ['a whitespace role', '   ', 'MEMBER', 'Member'],
  ])('reads %s as Member without a correction', (_name, raw, role, label) => {
    expect(resolveImportOrgRole(raw)).toEqual({ kind: 'role', role, corrected: false, label });
  });

  it.each([
    ['the role key', 'ADMIN', 'ADMIN', 'Admin'],
    ['the label', 'Gig Coordinator', 'GIG_COORDINATOR', 'Gig Coordinator'],
    ['the key with underscores', 'GIG_COORDINATOR', 'GIG_COORDINATOR', 'Gig Coordinator'],
    ['a hyphenated label', 'gig-coordinator', 'GIG_COORDINATOR', 'Gig Coordinator'],
    ['a lowercase underscored key', 'gig_coordinator', 'GIG_COORDINATOR', 'Gig Coordinator'],
    ['a padded lowercase label', '  finance  ', 'FINANCE', 'Finance'],
    ['a dotted label', 'Gig.Coordinator', 'GIG_COORDINATOR', 'Gig Coordinator'],
    ['a trailing dot', 'Member.', 'MEMBER', 'Member'],
    ['a Clerk role name', 'org:admin', 'ADMIN', 'Admin'],
  ])('matches %s exactly without a correction', (_name, raw, role, label) => {
    expect(resolveImportOrgRole(raw)).toEqual({ kind: 'role', role, corrected: false, label });
  });

  it.each([
    ['Adnim', 'ADMIN', 'Admin', "'Adnim' is read as Admin"],
    ['Finanse', 'FINANCE', 'Finance', "'Finanse' is read as Finance"],
    [
      'Gig Cordinator',
      'GIG_COORDINATOR',
      'Gig Coordinator',
      "'Gig Cordinator' is read as Gig Coordinator",
    ],
    ['Membr', 'MEMBER', 'Member', "'Membr' is read as Member"],
    ['Admins', 'ADMIN', 'Admin', "'Admins' is read as Admin"],
    ['Mebmer', 'MEMBER', 'Member', "'Mebmer' is read as Member"],
  ])('corrects the misspelt role %s to %s', (raw, role, label, message) => {
    expect(resolveImportOrgRole(raw)).toEqual({
      kind: 'role',
      role,
      corrected: true,
      owner: false,
      label,
      message,
    });
  });

  it.each(['Owner', 'owner', 'OWNER', ' Owner '])(
    'imports %s as Admin with a correction',
    (raw) => {
      expect(resolveImportOrgRole(raw)).toEqual({
        kind: 'role',
        role: 'ADMIN',
        corrected: true,
        owner: true,
        label: 'Admin',
        message: 'an Owner is imported as Admin',
      });
    }
  );

  it.each([
    ['Manager', "unknown role 'Manager'; use Member, Admin, Finance or Gig Coordinator"],
    ['Coordinator', "unknown role 'Coordinator'; use Member, Admin, Finance or Gig Coordinator"],
    ['guest', "unknown role 'guest'; use Member, Admin, Finance or Gig Coordinator"],
    ['Owners', "unknown role 'Owners'; use Member, Admin, Finance or Gig Coordinator"],
    [
      'Stage Manager',
      "unknown role 'Stage Manager'; use Member, Admin, Finance or Gig Coordinator",
    ],
    ['Adm', "unknown role 'Adm'; use Member, Admin, Finance or Gig Coordinator"],
    ['---', "unknown role '---'; use Member, Admin, Finance or Gig Coordinator"],
  ])('refuses %s, which matches no role', (raw, message) => {
    expect(resolveImportOrgRole(raw)).toEqual({ kind: 'unknown', message });
  });
});
