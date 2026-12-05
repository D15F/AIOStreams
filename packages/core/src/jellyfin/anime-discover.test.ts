import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
// Loaded first, as the server does: entering through jellyfin/ hits an import
// cycle between the logger and the task registry.
import '../utils/index.js';
import { animeDiscoverPage, animeHandOff } from './anime-discover.js';
import type { AIOStreams } from '../main/index.js';
import type { AnimeEntry } from '../anime-database/types.js';
import type { AniListEntry, AniListPage } from '../metadata/anilist.js';

/** A setup whose meta addons take ids with these prefixes. */
function engineTaking(
  prefixes: string[],
  streams: Record<string, number> = {}
) {
  return {
    canGetMeta: (_type: string, id: string) =>
      prefixes.some((p) => id.startsWith(p)),
    streamAddonCount: (_type: string, id: string) =>
      Object.entries(streams).find(([p]) => id.startsWith(p))?.[1] ?? 0,
    applyPosterService: async (items: unknown[]) => items,
  } as unknown as AIOStreams;
}

const ani = (id: number, title: string, format = 'TV'): AniListEntry => ({
  id,
  title,
  format: format as AniListEntry['format'],
  genres: [],
});

function entry(
  ids: { imdb?: string; tvdb?: number; tmdb?: number; kitsu?: number },
  opts: { showTitle?: string; tmdbSeason?: number } = {}
): AnimeEntry {
  return {
    type: 'TV',
    mappings: {
      imdbId: ids.imdb,
      thetvdbId: ids.tvdb,
      themoviedbId: ids.tmdb,
      kitsuId: ids.kitsu,
    },
    imdb: ids.imdb ? { id: ids.imdb, title: opts.showTitle } : null,
    tmdb: { seasonNumber: opts.tmdbSeason ?? null, seasonId: null },
    tvdb: { seasonNumber: null, seasonId: null },
  } as AnimeEntry;
}

describe('animeHandOff', () => {
  it('hands a show off by IMDb, then TVDB, then TMDB', () => {
    const e = entry({ imdb: 'tt2560140', tvdb: 267440, tmdb: 1429 });
    assert.deepEqual(animeHandOff(engineTaking(['tt']), ani(1, 'AoT'), e), {
      id: 'tt2560140',
      type: 'series',
    });
    assert.equal(
      animeHandOff(engineTaking(['tvdb:']), ani(1, 'AoT'), e)?.id,
      'tvdb:267440'
    );
  });

  it('keeps a film a film, unless it maps into a show', () => {
    const film = entry({ imdb: 'tt5323662', tmdb: 378064 });
    assert.deepEqual(
      animeHandOff(
        engineTaking(['tt']),
        ani(2, 'A Silent Voice', 'MOVIE'),
        film
      ),
      { id: 'tt5323662', type: 'movie' }
    );
    const special = entry({ imdb: 'tt2560140' }, { tmdbSeason: 0 });
    assert.equal(
      animeHandOff(engineTaking(['tt']), ani(3, 'Recap', 'MOVIE'), special)
        ?.type,
      'series'
    );
  });

  it('falls back to kitsu: for an entry no show id maps', () => {
    assert.equal(
      animeHandOff(engineTaking(['kitsu:']), ani(4, 'New'), entry({ kitsu: 9 }))
        ?.id,
      'kitsu:9'
    );
    assert.equal(
      animeHandOff(engineTaking(['tt']), ani(4, 'New'), null),
      undefined
    );
  });
});

describe('animeDiscoverPage', () => {
  // Trending: AoT S3, Frieren, AoT S1, AoT S2, then page 2.
  const pages: Record<number, AniListPage> = {
    1: {
      entries: [
        ani(10, 'Attack on Titan Season 3'),
        ani(20, 'Frieren'),
        ani(11, 'Attack on Titan'),
        ani(12, 'Attack on Titan Season 2'),
      ],
      total: 5000,
      hasNextPage: true,
    },
    2: { entries: [ani(30, 'Mob Psycho 100')], total: 5, hasNextPage: false },
  };
  const entries: Record<number, AnimeEntry> = {
    10: entry({ imdb: 'tt2560140' }, { showTitle: 'Attack on Titan' }),
    11: entry({ imdb: 'tt2560140' }, { showTitle: 'Attack on Titan' }),
    12: entry({ imdb: 'tt2560140' }, { showTitle: 'Attack on Titan' }),
    20: entry({ imdb: 'tt22248376' }, { showTitle: 'Frieren' }),
    30: entry({ imdb: 'tt5897304' }, { showTitle: 'Mob Psycho 100' }),
  };
  const asked: number[] = [];
  const deps = {
    page: async (_f: unknown, n: number) => {
      asked.push(n);
      return pages[n];
    },
    lookup: async (id: number) => entries[id] ?? null,
  };
  const engine = engineTaking(['tt']);

  it('shows each show once, at its best place, under its own name', async () => {
    const out = await animeDiscoverPage(
      engine,
      { filters: {}, startIndex: 0, limit: 2 },
      deps
    );
    assert.deepEqual(
      out.previews.map((p) => [p.id, p.name]),
      [
        ['tt2560140', 'Attack on Titan'],
        ['tt22248376', 'Frieren'],
      ]
    );
    assert.equal(out.total, undefined, 'not known before the end');
  });

  it('pages by show, and knows the total once the list ends', async () => {
    asked.length = 0;
    const out = await animeDiscoverPage(
      engine,
      { filters: {}, startIndex: 2, limit: 10 },
      deps
    );
    assert.deepEqual(
      out.previews.map((p) => p.id),
      ['tt5897304']
    );
    assert.equal(out.total, 3);
    assert.deepEqual(asked, [1, 2]);
  });
});
