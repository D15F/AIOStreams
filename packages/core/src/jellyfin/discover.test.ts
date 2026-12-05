import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
// Loaded first, as the server does: entering through jellyfin/ hits an import
// cycle between the logger and the task registry.
import '../utils/index.js';
import {
  DISCOVER_GENRE_CATALOG,
  discoverFiltersFor,
  discoverPage,
  offersDiscover,
} from './discover.js';
import { genreId } from './ids.js';
import type { AIOStreams } from '../main/index.js';
import type {
  TMDBDiscoverPage,
  TMDBMetadata,
  TMDBTitle,
} from '../metadata/tmdb.js';

/**
 * Addons that take only tmdb: ids, so every title keeps its TMDB id, and no
 * poster service.
 */
const engine = {
  canGetMeta: (_type: string, id: string) => id.startsWith('tmdb:'),
  streamAddonCount: (_type: string, id: string) =>
    id.startsWith('tmdb:') ? 1 : 0,
  applyPosterService: async (items: unknown[]) => items,
} as unknown as AIOStreams;

/**
 * A TMDB whose list for each kind is `total` titles numbered from 0, most
 * popular first. Records the pages asked for.
 */
function fakeTmdb(totals: { movie?: number; tv?: number }) {
  const asked: string[] = [];
  const tmdb = {
    async discover(
      kind: 'movie' | 'tv',
      page: number
    ): Promise<TMDBDiscoverPage> {
      asked.push(`${kind}:${page}`);
      const total = totals[kind] ?? 0;
      const titles: TMDBTitle[] = [];
      for (let i = (page - 1) * 20; i < Math.min(page * 20, total); i++) {
        titles.push({
          tmdbId: (kind === 'movie' ? 100_000 : 200_000) + i,
          mediaType: kind,
          title: `${kind} ${i}`,
          genreIds: [],
          popularity: 1000 - i,
          voteCount: 0,
        });
      }
      return { titles, totalResults: total };
    },
  } as unknown as TMDBMetadata;
  return { tmdb, asked };
}

const positions = (ids: string[]) => ids.map((id) => Number(id.slice(-5)));

describe('discoverPage', () => {
  it('reads the TMDB pages a window covers', async () => {
    const { tmdb, asked } = fakeTmdb({ movie: 10_000 });

    const page = await discoverPage(engine, tmdb, {
      kinds: ['movie'],
      startIndex: 30,
      limit: 20,
    });

    assert.deepEqual(asked, ['movie:2', 'movie:3']);
    assert.deepEqual(
      positions(page.previews.map((p) => p.id)),
      Array.from({ length: 20 }, (_, i) => 30 + i)
    );
    assert.equal(page.total, 10_000);
  });

  it('hands off tmdb: ids typed for the meta addon', async () => {
    const { tmdb } = fakeTmdb({ tv: 5 });

    const page = await discoverPage(engine, tmdb, {
      kinds: ['tv'],
      startIndex: 0,
      limit: 1,
    });

    assert.deepEqual(
      page.previews.map((p) => [p.id, p.type]),
      [['tmdb:200000', 'series']]
    );
  });

  it('stops at the end of the list', async () => {
    const { tmdb, asked } = fakeTmdb({ movie: 25 });

    const page = await discoverPage(engine, tmdb, {
      kinds: ['movie'],
      startIndex: 20,
      limit: 60,
    });

    assert.deepEqual(asked, ['movie:2']);
    assert.equal(page.previews.length, 5);
  });

  it('asks for nothing past the end', async () => {
    const { tmdb, asked } = fakeTmdb({ movie: 25 });

    const page = await discoverPage(engine, tmdb, {
      kinds: ['movie'],
      startIndex: 40,
      limit: 20,
    });

    assert.deepEqual(asked, ['movie:3']);
    assert.deepEqual(page.previews, []);
    assert.equal(page.total, 25);
  });

  it('splits the window across both kinds and adds their totals', async () => {
    const { tmdb } = fakeTmdb({ movie: 100, tv: 50 });

    const page = await discoverPage(engine, tmdb, {
      kinds: [],
      startIndex: 4,
      limit: 4,
    });

    assert.deepEqual(page.previews.map((p) => p.id).sort(), [
      'tmdb:100002',
      'tmdb:100003',
      'tmdb:200002',
      'tmdb:200003',
    ]);
    assert.equal(page.total, 150);
  });
});

describe('discoverFiltersFor', () => {
  const tmdb = {
    getGenres: async (kind: 'movie' | 'tv') =>
      kind === 'movie'
        ? [
            { id: 27, name: 'Horror' },
            { id: 18, name: 'Drama' },
          ]
        : [
            { id: 18, name: 'Drama' },
            { id: 10765, name: 'Sci-Fi & Fantasy' },
          ],
  } as unknown as TMDBMetadata;
  const none = { genres: [], genreIds: [], years: [], keywords: [] };

  it('passes the other filters to every kind', async () => {
    const out = await discoverFiltersFor(tmdb, ['movie', 'tv'], {
      ...none,
      years: [1999, 1990, 1995],
      minRating: 7,
      language: 'ja',
    });
    assert.deepEqual(out.kinds, ['movie', 'tv']);
    assert.deepEqual(out.filters.tv, {
      yearFrom: 1990,
      yearTo: 1999,
      minRating: 7,
      language: 'ja',
    });
  });

  it('keeps a vote floor of 0, which turns the floor off', async () => {
    const out = await discoverFiltersFor(tmdb, ['movie'], {
      ...none,
      minVotes: 0,
    });
    assert.equal(out.filters.movie?.minVotes, 0);
  });

  it('reads a genre id from the list it was picked from', async () => {
    const out = await discoverFiltersFor(tmdb, ['tv'], {
      ...none,
      genreIds: [genreId('series', DISCOVER_GENRE_CATALOG, 'Sci-Fi & Fantasy')],
    });
    assert.deepEqual(out.filters.tv?.genres, [10765]);
  });

  it('maps a shared genre to each kind’s own id', async () => {
    const out = await discoverFiltersFor(tmdb, ['movie', 'tv'], {
      ...none,
      genres: ['drama'],
    });
    assert.deepEqual(out.filters.movie?.genres, [18]);
    assert.deepEqual(out.filters.tv?.genres, [18]);
  });

  it('matches any of several genres when asked', async () => {
    const out = await discoverFiltersFor(tmdb, ['movie'], {
      ...none,
      genres: ['Horror', 'Drama'],
      genresAny: true,
    });
    assert.equal(out.filters.movie?.genresAny, true);
  });

  it('leaves out a kind that lacks the genre', async () => {
    const out = await discoverFiltersFor(tmdb, ['movie', 'tv'], {
      ...none,
      genres: ['Horror'],
    });
    assert.deepEqual(out.kinds, ['movie']);
  });
});

describe('offersDiscover', () => {
  it('offers Discover to the AIOStreams apps only', () => {
    assert.equal(offersDiscover('AIOStreams Web'), true);
    assert.equal(offersDiscover('AIOStreams Android TV'), true);
    assert.equal(offersDiscover('Infuse-Direct'), false);
    assert.equal(offersDiscover('Kodi'), false);
    assert.equal(offersDiscover('Jellyfin Web'), false);
  });
});
