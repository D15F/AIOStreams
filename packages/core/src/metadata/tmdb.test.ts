import assert from 'node:assert/strict';
import { before, beforeEach, describe, it, mock } from 'node:test';
import { TMDBMetadata } from './tmdb.js';
import { settingsStore } from '../config/index.js';
import { SettingsRepository } from '../db/repositories/settings.js';

/**
 * A client whose getJson answers with `response` instead of calling TMDB.
 * Both auth values are set so the constructor never reads the app config.
 */
function clientAnswering(response: unknown): TMDBMetadata {
  const tmdb = new TMDBMetadata({ accessToken: 'test', apiKey: 'test' });
  mock.method(tmdb as any, 'getJson', async () => response);
  return tmdb;
}

describe('TMDBMetadata.discover', () => {
  before(async () => {
    // The cache reads the app config, so load it with no saved settings.
    mock.method(SettingsRepository, 'getAll', async () => []);
    mock.method(SettingsRepository, 'getVersion', async () => 0);
    await settingsStore.initialise();
  });

  beforeEach(async () => {
    // Pages are cached across clients, so one test's page must not leak into the next.
    await TMDBMetadata['discoverCache'].clear();
  });

  it('asks TMDB once for a page it has already fetched', async () => {
    const tmdb = new TMDBMetadata({ accessToken: 'test', apiKey: 'test' });
    const getJson = mock.method(tmdb as any, 'getJson', async () => ({
      results: [{ id: 1, title: 'Monster' }],
      total_results: 1,
      total_pages: 1,
    }));

    const first = await tmdb.discover('movie', 1);
    const second = await tmdb.discover('movie', 1);
    await tmdb.discover('movie', 2);

    assert.deepEqual(second, first);
    assert.equal(getJson.mock.callCount(), 2); // page 1 once, page 2 once
  });

  it('caps the total at what TMDB will page through', async () => {
    const tmdb = clientAnswering({
      results: [{ id: 1, title: 'Monster' }],
      total_results: 20001,
      total_pages: 1001,
    });

    const page = await tmdb.discover('movie', 1);

    assert.equal(page.totalResults, 10000);
  });

  it('keeps a total under the cap as it is', async () => {
    const tmdb = clientAnswering({
      results: [{ id: 1, title: 'Monster' }],
      total_results: 37,
      total_pages: 2,
    });

    const page = await tmdb.discover('movie', 1);

    assert.equal(page.totalResults, 37);
  });

  it('maps movies by title and shows by name, and drops untitled results', async () => {
    const tmdb = clientAnswering({
      results: [
        { id: 1, title: 'Akira', release_date: '1988-07-16' },
        { id: 2, name: 'Monster', first_air_date: '2004-04-07' },
        { id: 3 },
      ],
      total_results: 3,
      total_pages: 1,
    });

    const page = await tmdb.discover('tv', 1);

    assert.deepEqual(
      page.titles.map((t) => [t.tmdbId, t.title, t.date, t.mediaType]),
      [
        [1, 'Akira', '1988-07-16', 'tv'],
        [2, 'Monster', '2004-04-07', 'tv'],
      ]
    );
  });

  it('sends the filters to TMDB, and caches each set apart', async () => {
    const tmdb = new TMDBMetadata({ accessToken: 'test', apiKey: 'test' });
    const getJson = mock.method(tmdb as any, 'getJson', async () => ({
      results: [],
      total_results: 0,
      total_pages: 0,
    }));

    await tmdb.discover('movie', 1);
    await tmdb.discover('movie', 1, { genres: [27], language: 'ja' });

    assert.equal(getJson.mock.callCount(), 2);
    assert.deepEqual(getJson.mock.calls[1].arguments, [
      '/discover/movie',
      {
        sort_by: 'popularity.desc',
        with_genres: '27',
        with_original_language: 'ja',
        'vote_count.gte': '100',
        page: '1',
      },
    ]);
  });

  it('returns an empty page when TMDB answers 404', async () => {
    const tmdb = clientAnswering(undefined);

    const page = await tmdb.discover('movie', 1);

    assert.deepEqual(page, { titles: [], totalResults: 0 });
  });
});

describe('TMDBMetadata.searchKeywords', () => {
  before(async () => {
    mock.method(SettingsRepository, 'getAll', async () => []);
    mock.method(SettingsRepository, 'getVersion', async () => 0);
    await settingsStore.initialise();
  });

  it('puts the exact name first and asks TMDB once per search', async () => {
    await TMDBMetadata['keywordSearchCache'].clear();
    const tmdb = new TMDBMetadata({ accessToken: 'test', apiKey: 'test' });
    const getJson = mock.method(tmdb as any, 'getJson', async () => ({
      results: [
        { id: 2, name: 'heist gone wrong' },
        { id: 1, name: 'Heist' },
      ],
    }));

    const found = await tmdb.searchKeywords(' Heist ');
    await tmdb.searchKeywords('heist');

    assert.deepEqual(
      found.map((k) => k.id),
      [1, 2]
    );
    assert.equal(getJson.mock.callCount(), 1);
    assert.deepEqual(await tmdb.searchKeywords('   '), []);
  });
});

describe('TMDBMetadata.getWatchProviders', () => {
  before(async () => {
    mock.method(SettingsRepository, 'getAll', async () => []);
    mock.method(SettingsRepository, 'getVersion', async () => 0);
    await settingsStore.initialise();
  });

  it('lists streaming services in the region’s order, without stores', async () => {
    await TMDBMetadata['watchProviderCache'].clear();
    const tmdb = new TMDBMetadata({ accessToken: 'test', apiKey: 'test' });
    mock.method(tmdb as any, 'getJson', async () => ({
      results: [
        {
          provider_id: 2,
          provider_name: 'Apple TV Store',
          display_priority: 0,
        },
        {
          provider_id: 9,
          provider_name: 'Amazon Prime Video',
          display_priorities: { GB: 2 },
        },
        {
          provider_id: 8,
          provider_name: 'Netflix',
          display_priorities: { GB: 1 },
          logo_path: '/n.jpg',
        },
        {
          provider_id: 1825,
          provider_name: 'HBO Max Amazon Channel',
          display_priority: 1,
        },
      ],
    }));

    const found = await tmdb.getWatchProviders('tv', 'GB');

    assert.deepEqual(found, [
      { id: 8, name: 'Netflix', logoPath: '/n.jpg' },
      { id: 9, name: 'Amazon Prime Video', logoPath: undefined },
    ]);
  });
});

describe('TMDBMetadata.getGenres', () => {
  before(async () => {
    mock.method(SettingsRepository, 'getAll', async () => []);
    mock.method(SettingsRepository, 'getVersion', async () => 0);
    await settingsStore.initialise();
  });

  it('lists each kind’s genres, asking TMDB once a day', async () => {
    await TMDBMetadata['genreListCache'].clear();
    const tmdb = new TMDBMetadata({ accessToken: 'test', apiKey: 'test' });
    const getJson = mock.method(tmdb as any, 'getJson', async (path: string) =>
      path === '/genre/tv/list'
        ? { genres: [{ id: 10765, name: 'Sci-Fi & Fantasy' }] }
        : { genres: [{ id: 878, name: 'Science Fiction' }] }
    );

    const tv = await tmdb.getGenres('tv');
    await tmdb.getGenres('tv');
    const movie = await tmdb.getGenres('movie');

    assert.deepEqual(tv, [{ id: 10765, name: 'Sci-Fi & Fantasy' }]);
    assert.deepEqual(movie, [{ id: 878, name: 'Science Fiction' }]);
    assert.equal(getJson.mock.callCount(), 2);
  });
});
