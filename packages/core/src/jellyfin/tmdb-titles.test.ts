import assert from 'node:assert/strict';
import { before, describe, it, mock } from 'node:test';
// Loaded first, as the server does: entering through jellyfin/ hits an import
// cycle between the logger and the task registry.
import '../utils/index.js';
import { settingsStore } from '../config/index.js';
import { SettingsRepository } from '../db/repositories/settings.js';
import { handOffId } from './tmdb-titles.js';
import type { AIOStreams } from '../main/index.js';
import type { TMDBMetadata } from '../metadata/tmdb.js';

/**
 * A configuration whose meta addons take ids with `meta` prefixes and whose
 * stream addons are `streams` per prefix.
 */
function setup(meta: string[], streams: Record<string, number> = {}) {
  return {
    canGetMeta: (_type: string, id: string) =>
      meta.some((p) => id.startsWith(p)),
    streamAddonCount: (_type: string, id: string) =>
      Object.entries(streams).find(([p]) => id.startsWith(p))?.[1] ?? 0,
  } as unknown as AIOStreams;
}

/** TMDB's external ids, as /external_ids would give them. Ids far past the offline table. */
function tmdbWith(ids: { imdb?: string; tvdb?: number }) {
  return {
    getImdbId: async () => ids.imdb,
    getTvdbId: async () => ids.tvdb,
  } as unknown as TMDBMetadata;
}

const movie = { mediaType: 'movie' as const, tmdbId: 990_000_001 };
const show = { mediaType: 'tv' as const, tmdbId: 990_000_002 };

before(async () => {
  // The offline id table reads the app config, so load it with no saved settings.
  mock.method(SettingsRepository, 'getAll', async () => []);
  mock.method(SettingsRepository, 'getVersion', async () => 0);
  await settingsStore.initialise();
});

describe('handOffId for movies', () => {
  it('uses IMDb when it reaches as many stream addons as tmdb:', async () => {
    const id = await handOffId(
      setup(['tmdb:', 'tt'], { 'tmdb:': 2, tt: 2 }),
      tmdbWith({ imdb: 'tt1234567' }),
      movie
    );
    assert.equal(id, 'tt1234567');
  });

  it('uses tmdb: when more stream addons take it', async () => {
    const id = await handOffId(
      setup(['tmdb:', 'tt'], { 'tmdb:': 3, tt: 1 }),
      tmdbWith({ imdb: 'tt1234567' }),
      movie
    );
    assert.equal(id, 'tmdb:990000001');
  });

  it('falls back to tmdb: when there is no IMDb id', async () => {
    const id = await handOffId(
      setup(['tmdb:', 'tt'], { tt: 2 }),
      tmdbWith({}),
      movie
    );
    assert.equal(id, 'tmdb:990000001');
  });

  it('leaves out a movie nothing here can open', async () => {
    const id = await handOffId(setup(['tt'], { tt: 2 }), tmdbWith({}), movie);
    assert.equal(id, undefined);
  });
});

describe('handOffId for shows', () => {
  it('prefers IMDb', async () => {
    const id = await handOffId(
      setup(['tt', 'tvdb:', 'tmdb:']),
      tmdbWith({ imdb: 'tt7654321', tvdb: 42 }),
      show
    );
    assert.equal(id, 'tt7654321');
  });

  it('uses tvdb: when there is no IMDb id', async () => {
    const id = await handOffId(
      setup(['tt', 'tvdb:', 'tmdb:']),
      tmdbWith({ tvdb: 42 }),
      show
    );
    assert.equal(id, 'tvdb:42');
  });

  it('uses tmdb: only when no meta addon takes the others', async () => {
    const id = await handOffId(
      setup(['tmdb:']),
      tmdbWith({ imdb: 'tt7654321', tvdb: 42 }),
      show
    );
    assert.equal(id, 'tmdb:990000002');
  });
});
