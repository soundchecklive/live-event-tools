import { DEFAULT_API_URL } from '../constants.ts';
import type { DirectoryFetch } from '../directory.ts';
import { getDirectoryCity, listDirectoryCities, sanitizeForTerminal } from '../directory.ts';
import type { AgentFormat } from '../types.ts';

export interface DirectoryOptions {
  city?: string | undefined;
  agent?: AgentFormat | undefined;
  apiUrl?: string | undefined;
  stdout: NodeJS.WritableStream;
  fetchImpl: DirectoryFetch;
}

function writeAgentDoc(stdout: NodeJS.WritableStream, command: string, agent: AgentFormat | undefined, value: Record<string, unknown>): void {
  if (agent === 'json') {
    stdout.write(`${JSON.stringify({ command, ...value }, null, 2)}\n`);
    return;
  }
  if (agent === 'markdown') {
    stdout.write(`# Soundcheck directory: ${command}\n\n\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\`\n`);
    return;
  }
  stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

export async function runDirectoryCitiesCommand(options: DirectoryOptions): Promise<number> {
  const result = await listDirectoryCities(options.fetchImpl, options.apiUrl ?? DEFAULT_API_URL);
  if (!result.ok) {
    writeAgentDoc(options.stdout, 'directory cities', options.agent, { ok: false, error: result.error ?? 'request failed' });
    return 1;
  }
  const cities = result.data?.cities ?? [];
  if (options.agent) {
    writeAgentDoc(options.stdout, 'directory cities', options.agent, { ok: true, cities });
    return 0;
  }
  if (cities.length === 0) {
    options.stdout.write('No cities found in the public directory.\n');
    return 0;
  }
  const lines = cities.map((city) => {
    const region = city.region ? `, ${sanitizeForTerminal(city.region)}` : '';
    return `  ${sanitizeForTerminal(city.city_key)} - ${sanitizeForTerminal(city.city)}${region} (${city.venue_count} venues)`;
  });
  options.stdout.write(`${['Soundcheck public directory - cities:', ...lines, '', 'Pass --city <key> to "directory venues" to see venues in a city.'].join('\n')}\n`);
  return 0;
}

export async function runDirectoryVenuesCommand(options: DirectoryOptions): Promise<number> {
  if (!options.city) {
    const message = 'directory venues needs --city <key>; run "directory cities" first to find one';
    writeAgentDoc(options.stdout, 'directory venues', options.agent, { ok: false, error: message });
    return 2;
  }
  const result = await getDirectoryCity(options.fetchImpl, options.city, options.apiUrl ?? DEFAULT_API_URL);
  if (!result.ok) {
    writeAgentDoc(options.stdout, 'directory venues', options.agent, { ok: false, error: result.error ?? 'request failed' });
    return 1;
  }
  const venues = result.data?.venues ?? [];
  if (options.agent) {
    writeAgentDoc(options.stdout, 'directory venues', options.agent, { ok: true, city: result.data?.city, venues });
    return 0;
  }
  if (venues.length === 0) {
    options.stdout.write(`No venues found for "${sanitizeForTerminal(options.city)}".\n`);
    return 0;
  }
  const lines = venues.map((venue) => {
    const venueType = venue.venue_type ? ` (${sanitizeForTerminal(venue.venue_type)})` : '';
    const capacity = venue.capacity ? `, capacity ${venue.capacity}` : '';
    return `  ${sanitizeForTerminal(venue.name)}${venueType}${capacity}`;
  });
  const cityLabel = sanitizeForTerminal(result.data?.city.city ?? options.city);
  options.stdout.write(`${[`Soundcheck public directory - venues in ${cityLabel}:`, ...lines].join('\n')}\n`);
  return 0;
}
