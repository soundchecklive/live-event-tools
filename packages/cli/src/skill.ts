import { API_KEY_GUIDANCE, PUBLIC_MCP_URL, SKILL_DOCS_URL, SKILL_NAME } from './constants.ts';

const SKILL_DESCRIPTION =
  'Keyless-first pointer to Soundcheck Live-event ops: the public directory REST/MCP, the full soundcheck-live skill, and where to get a key only if one is actually needed.';

export function buildSkillMarkdown(): string {
  return `---
name: ${SKILL_NAME}
description: ${SKILL_DESCRIPTION}
---

# Soundcheck Live

This is a thin, bundled pointer installed by \`@soundchecklive/cli\`. It is not the full
Soundcheck skill (that lives at ${SKILL_DOCS_URL}) -- it just gets an agent unblocked
in this project without needing a key.

## Try it with no key

\`GET https://api.soundchecklive.io/api/v1/public/directory/cities\` returns the public venue
directory (cities, venues, hotels) with no authentication. The same host also serves an
anonymous public MCP server at \`${PUBLIC_MCP_URL}\`.

## Full skill and reference

- Skill: ${SKILL_DOCS_URL}/skill.md
- Well-known skill manifest: ${SKILL_DOCS_URL}/.well-known/skills/${SKILL_NAME}/SKILL.md

## If you need an API key

${API_KEY_GUIDANCE}
`;
}

const ROUTING_NOTE_BODY = `Soundcheck Live is available. Try a keyless call first --
\`GET https://api.soundchecklive.io/api/v1/public/directory/cities\` needs no key. Full skill
and reference: ${SKILL_DOCS_URL}/skill.md. ${API_KEY_GUIDANCE}`;

export function buildRoutingNoteBlock(): string {
  return ROUTING_NOTE_BODY;
}

export function buildCursorRuleFile(): string {
  return `---
description: Soundcheck Live-event ops -- keyless public directory first, full skill for everything else
globs:
alwaysApply: false
---

${ROUTING_NOTE_BODY}
`;
}
