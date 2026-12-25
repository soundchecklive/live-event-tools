import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface PlaceGeo {
  city: string;
  region: string;
  country: string;
  lat?: number;
  lng?: number;
}

export interface VenuePlace {
  id: string;
  name: string;
  aliases: string[];
  type: 'venue';
  geo: PlaceGeo;
  capacity?: number;
  tags: string[];
}

export interface HotelPlace {
  id: string;
  name: string;
  aliases: string[];
  type: 'hotel';
  geo: PlaceGeo;
  rooms?: number;
  tags: string[];
}

export type Place = VenuePlace | HotelPlace;

export interface SearchPlacesOptions {
  type?: 'venue' | 'hotel';
  city?: string;
  region?: string;
  country?: string;
  tag?: string;
  limit?: number;
}

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), '../data');

function loadJson<T>(filename: string): readonly T[] {
  return JSON.parse(readFileSync(join(DATA_DIR, filename), 'utf8')) as T[];
}

export const VENUES: readonly VenuePlace[] = loadJson<VenuePlace>('venues.json');
export const HOTELS: readonly HotelPlace[] = loadJson<HotelPlace>('hotels.json');
export const PLACES: readonly Place[] = [...VENUES, ...HOTELS];

const PLACES_BY_ID = new Map<string, Place>(PLACES.map((place) => [place.id, place]));

export function getPlaceById(id: string): Place | undefined {
  return PLACES_BY_ID.get(id);
}

function matchesText(place: Place, needle: string): boolean {
  const haystack = [
    place.id,
    place.name,
    ...place.aliases,
    place.geo.city,
    place.geo.region,
    place.geo.country,
    ...place.tags,
  ]
    .join(' ')
    .toLowerCase();
  return needle
    .split(/\s+/)
    .filter(Boolean)
    .every((token) => haystack.includes(token));
}

export function searchPlaces(query = '', options: SearchPlacesOptions = {}): Place[] {
  const needle = query.trim().toLowerCase();
  const city = options.city?.trim().toLowerCase();
  const region = options.region?.trim().toLowerCase();
  const country = options.country?.trim().toLowerCase();
  const tag = options.tag?.trim().toLowerCase();

  const matches = PLACES.filter((place) => {
    if (options.type && place.type !== options.type) return false;
    if (city && place.geo.city.toLowerCase() !== city) return false;
    if (region && place.geo.region.toLowerCase() !== region) return false;
    if (country && place.geo.country.toLowerCase() !== country) return false;
    if (tag && !place.tags.some((t) => t.toLowerCase() === tag)) return false;
    if (needle && !matchesText(place, needle)) return false;
    return true;
  });

  if (options.limit !== undefined && options.limit >= 0) {
    return matches.slice(0, options.limit);
  }
  return matches;
}
