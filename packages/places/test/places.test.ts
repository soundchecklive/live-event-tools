import assert from 'node:assert/strict';
import test from 'node:test';

import { getPlaceById, HOTELS, PLACES, searchPlaces, VENUES } from '../dist/index.js';

test('loads non-empty venues and hotels catalogs with unique IDs', () => {
  assert.ok(VENUES.length > 0);
  assert.ok(HOTELS.length > 0);
  assert.equal(PLACES.length, VENUES.length + HOTELS.length);

  const ids = new Set<string>();
  for (const place of PLACES) {
    assert.ok(place.id.length > 0);
    assert.equal(ids.has(place.id), false, `duplicate id: ${place.id}`);
    ids.add(place.id);
    assert.ok(place.name.trim().length > 0);
    assert.ok(place.type === 'venue' || place.type === 'hotel');
    assert.ok(place.geo.city.trim().length > 0);
    assert.ok(place.geo.region.trim().length > 0);
    assert.ok(place.geo.country.trim().length > 0);
    if (place.geo.lat !== undefined) {
      assert.ok(place.geo.lat >= -90 && place.geo.lat <= 90);
    }
    if (place.geo.lng !== undefined) {
      assert.ok(place.geo.lng >= -180 && place.geo.lng <= 180);
    }
    if (place.type === 'venue' && place.capacity !== undefined) {
      assert.ok(place.capacity > 0);
    }
    if (place.type === 'hotel' && place.rooms !== undefined) {
      assert.ok(place.rooms > 0);
    }
  }
});

test('getPlaceById resolves venues, hotels, and returns undefined for unknown IDs', () => {
  const msg = getPlaceById('venue_madison-square-garden');
  assert.equal(msg?.name, 'Madison Square Garden');
  assert.equal(msg?.type, 'venue');

  const plaza = getPlaceById('hotel_the-plaza-new-york');
  assert.equal(plaza?.name, 'The Plaza Hotel');
  assert.equal(plaza?.type, 'hotel');

  assert.equal(getPlaceById('venue_does-not-exist'), undefined);
});

test('searchPlaces filters by query, alias, type, city, region, tag, and limit', () => {
  assert.ok(searchPlaces('MSG').some((p) => p.id === 'venue_madison-square-garden'));

  const nyVenues = searchPlaces('', { type: 'venue', city: 'New York' });
  assert.ok(nyVenues.length > 0);
  assert.ok(nyVenues.every((p) => p.type === 'venue' && p.geo.city === 'New York'));

  const limited = searchPlaces('', { type: 'hotel', limit: 2 });
  assert.equal(limited.length, 2);

  const arenaResults = searchPlaces('', { tag: 'arena' });
  assert.ok(arenaResults.length > 0);
  assert.ok(arenaResults.every((p) => p.tags.includes('arena')));

  assert.deepEqual(searchPlaces('zzzzzz-no-such-venue'), []);
});
