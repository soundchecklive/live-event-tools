import { Temporal } from 'temporal-polyfill';

import { isJsonObject } from '../shared/parseBoundary.js';
import type { JsonObject, RawJson } from '../shared/parseBoundaryTypes.js';
import { UEF_CIVIL_DAY, type UefRuleProblem } from './rules.js';
import { UEF_VOCABULARIES } from './version.js';

export const UEF_LOCAL_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const UEF_SCHEDULE_LIMITS = Object.freeze({
  stageName: 80,
  stageNotes: 2000,
  stageSize: 200,
  stageHouseTech: 100,
  keyTimes: 200,
  keyTimeNote: 500,
  eventStageNotes: 2000,
  timingLabel: 120,
  instructions: 4000,
  speakerName: 120,
  speakerRelationship: 120,
  sectionLocation: 200,
  sectionGearNotes: 2000,
});

const rows = (value: RawJson): JsonObject[] =>
  Array.isArray(value) ? value.filter(isJsonObject) : [];

const text = (value: RawJson): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

type Report = (path: string, message: string) => void;

export function isUefEventTime(value: string, allowDate: boolean): boolean {
  if (allowDate && UEF_CIVIL_DAY.safeParse(value).success) return true;
  try {
    Temporal.Instant.from(value);
    return true;
  } catch {
    if (!/^\d{4}-\d{2}-\d{2}[T ]/.test(value)) return false;
  }
  try {
    Temporal.PlainDateTime.from(value);
    return true;
  } catch {
    return false;
  }
}

function checkCalls(row: JsonObject, path: string, report: Report): void {
  for (const key of ['call_start', 'call_end']) {
    const value = text(row[key]);
    if (value !== undefined && !isUefEventTime(value, true)) {
      report(`${path}.${key}`, 'must be a valid civil date, timestamp or local date-time');
    }
  }
}

interface VenueStages {
  byRef: Map<string, JsonObject>;
  byName: Map<string, JsonObject>;
}

function checkStageDetails(stage: JsonObject, path: string, report: Report): void {
  const { stageName, stageNotes, stageSize, stageHouseTech } = UEF_SCHEDULE_LIMITS;
  const name = text(stage.name)?.replace(/\s+/g, ' ');
  if (!name || name.length > stageName) {
    report(path, `Stage name is required (up to ${stageName} characters)`);
  }
  if ((text(stage.notes)?.length ?? 0) > stageNotes) {
    report(path, `Notes must be text up to ${stageNotes} characters`);
  }
  if ((text(stage.stage_size)?.length ?? 0) > stageSize) {
    report(path, `Stage size must be text up to ${stageSize} characters`);
  }
  if (Array.isArray(stage.house_tech) && stage.house_tech.length > stageHouseTech) {
    report(path, `house_tech must be a list of up to ${stageHouseTech} items`);
  }
}

function indexStages(doc: JsonObject, prefix: string, report: Report): Map<string, VenueStages> {
  const venues = new Map<string, VenueStages>();
  rows(doc.venues).forEach((venue, index) => {
    const byRef = new Map<string, JsonObject>();
    const byName = new Map<string, JsonObject>();
    const names = new Set<string>();
    rows(venue.stages).forEach((stage, pos) => {
      const path = `${prefix}venues[${index}].stages[${pos}]`;
      checkStageDetails(stage, path, report);
      const name = text(stage.name)?.toLowerCase();
      const ref = text(stage.ref);
      if (name !== undefined) {
        if (names.has(name)) report(`${path}.name`, 'repeats another stage of this venue');
        names.add(name);
        if (ref === undefined) byName.set(name, stage);
      }
      if (ref !== undefined) {
        if (byRef.has(ref)) report(`${path}.ref`, 'repeats another stage ref of this venue');
        byRef.set(ref, stage);
      }
    });
    const ref = text(venue.ref);
    if (ref !== undefined) venues.set(ref, { byRef, byName });
  });
  return venues;
}

function checkStages(
  event: JsonObject,
  path: string,
  venues: ReadonlyMap<string, VenueStages>,
  report: Report
): void {
  const entries = rows(event.stages);
  if (!entries.length) return;
  const venueRef = text(event.venue_ref);
  if (venueRef === undefined) {
    report(`${path}.stages`, "needs the gig's venue_ref, so the stages resolve to its venue");
    return;
  }
  const stages = venues.get(venueRef);
  if (!stages) return;
  const seen = new Set<JsonObject>();
  entries.forEach((entry, index) => {
    const at = `${path}.stages[${index}]`;
    const ref = text(entry.stage_ref) ?? '';
    const stage = stages.byRef.get(ref) ?? stages.byName.get(ref.toLowerCase());
    if (!stage) {
      report(`${at}.stage_ref`, `names ${ref}, which is not a stage of the gig's venue`);
      return;
    }
    if (seen.has(stage)) report(`${at}.stage_ref`, 'books the same stage twice');
    seen.add(stage);
    const max = UEF_SCHEDULE_LIMITS.eventStageNotes;
    if ((text(entry.notes)?.length ?? 0) > max) {
      report(`${at}.notes`, `must be at most ${max} characters`);
    }
  });
}

function checkKeyTimes(event: JsonObject, path: string, report: Report): void {
  const entries = rows(event.key_times);
  if (!entries.length) return;
  const { keyTimes, keyTimeNote } = UEF_SCHEDULE_LIMITS;
  if (entries.length > keyTimes) {
    report(`${path}.key_times`, `must have at most ${keyTimes} entries`);
  }
  const first = text(event.event_date);
  const last = text(event.end_date) ?? first;
  if (first === undefined) report(`${path}.key_times`, 'requires a dated gig');
  entries.forEach((entry, index) => {
    const at = `${path}.key_times[${index}]`;
    const day = text(entry.date);
    if (first && last && day && (day < first || day > last)) {
      report(`${at}.date`, "is outside the gig's dates");
    }
    const time = text(entry.time);
    if (!time || !UEF_LOCAL_TIME.test(time)) {
      report(`${at}.time`, 'must be a 24-hour HH:MM time');
    } else if (entry.past_midnight === true && time >= '12:00') {
      report(`${at}.time`, 'after midnight must be before 12:00');
    }
    if ((text(entry.note)?.length ?? 0) > keyTimeNote) {
      report(`${at}.note`, `must be at most ${keyTimeNote} characters`);
    }
  });
}

function checkClock(row: JsonObject, path: string, report: Report): void {
  for (const field of ['start', 'end']) {
    const value = text(row[field]);
    if (value !== undefined && !UEF_LOCAL_TIME.test(value)) {
      report(`${path}.${field}`, 'must be a 24-hour HH:MM time');
    }
  }
}

function checkChoice(
  row: JsonObject,
  key: string,
  vocabulary: string,
  path: string,
  report: Report
): void {
  const value = text(row[key]);
  if (value === undefined && (key !== 'playback_source' || row[key] === undefined)) return;
  const options = UEF_VOCABULARIES[vocabulary] ?? [];
  if (!value || !options.includes(value)) {
    report(`${path}.${key}`, `must be one of ${options.join(', ')}`);
  }
}

function checkLength(value: RawJson, path: string, max: number, report: Report): void {
  if ((text(value)?.length ?? 0) > max) report(path, `cannot exceed ${max} characters`);
}

function checkCue(cue: JsonObject, path: string, report: Report): void {
  checkClock(cue, path, report);
  checkChoice(cue, 'timing_mode', 'run_of_show_timing_modes', path, report);
  checkChoice(cue, 'playback_source', 'run_of_show_playback_sources', path, report);
  const roles = UEF_VOCABULARIES.run_of_show_note_roles ?? [];
  if (
    Array.isArray(cue.note_roles) &&
    cue.note_roles.some((role) => !roles.includes(text(role) ?? ''))
  ) {
    report(`${path}.note_roles`, `must be any of ${roles.join(', ')}`);
  }
  if (
    typeof cue.duration_minutes === 'number' &&
    typeof cue.duration_max_minutes === 'number' &&
    cue.duration_max_minutes < cue.duration_minutes
  ) {
    report(`${path}.duration_max_minutes`, 'must be at least duration_minutes');
  }
  const limits = UEF_SCHEDULE_LIMITS;
  checkLength(cue.timing_label, `${path}.timing_label`, limits.timingLabel, report);
  checkLength(cue.instructions, `${path}.instructions`, limits.instructions, report);
  rows(cue.speakers).forEach((speaker, index) => {
    const at = `${path}.speakers[${index}]`;
    checkLength(speaker.name, `${at}.name`, limits.speakerName, report);
    checkLength(speaker.relationship, `${at}.relationship`, limits.speakerRelationship, report);
  });
}

function checkSegment(segment: JsonObject, path: string, report: Report): void {
  checkClock(segment, path, report);
  checkChoice(segment, 'segment_kind', 'run_of_show_segment_kinds', path, report);
  checkChoice(segment, 'booking_state', 'run_of_show_booking_states', path, report);
  const limits = UEF_SCHEDULE_LIMITS;
  checkLength(segment.location, `${path}.location`, limits.sectionLocation, report);
  checkLength(segment.ensemble, `${path}.ensemble`, limits.sectionLocation, report);
  checkLength(segment.gear_notes, `${path}.gear_notes`, limits.sectionGearNotes, report);
}

export function uefScheduleProblems(
  doc: JsonObject,
  prefix: string,
  maxIssues = Infinity
): UefRuleProblem[] {
  const problems: UefRuleProblem[] = [];
  const report: Report = (path, message) => {
    if (problems.length < maxIssues) problems.push({ path, message });
  };
  const venues = indexStages(doc, prefix, report);
  rows(doc.events).forEach((event, index) => {
    const path = `${prefix}events[${index}]`;
    checkStages(event, path, venues, report);
    checkKeyTimes(event, path, report);
    rows(event.shifts).forEach((shift, i) => {
      const at = `${path}.shifts[${i}]`;
      checkCalls(shift, at, report);
      rows(shift.days).forEach((day, j) => checkCalls(day, `${at}.days[${j}]`, report));
    });
    rows(event.days).forEach((day, i) => {
      const at = `${path}.days[${i}]`;
      rows(day.run_of_show).forEach((cue, j) => checkCue(cue, `${at}.run_of_show[${j}]`, report));
      rows(day.segments).forEach((segment, j) =>
        checkSegment(segment, `${at}.segments[${j}]`, report)
      );
    });
  });
  return problems;
}
