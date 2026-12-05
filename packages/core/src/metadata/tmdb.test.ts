import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import { TMDBMetadata } from './tmdb.js';

/**
 * A client whose getJson answers with `response` instead of calling TMDB.
 * Both auth values are set so the constructor never reads the app config,
 * which isn't loaded in tests.
 */
function clientAnswering(response: unknown): TMDBMetadata {
  const tmdb = new TMDBMetadata({ accessToken: 'test', apiKey: 'test' });
  mock.method(tmdb as any, 'getJson', async () => response);
  return tmdb;
}

describe('TMDBMetadata.discover', () => {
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

  it('returns an empty page when TMDB answers 404', async () => {
    const tmdb = clientAnswering(undefined);

    const page = await tmdb.discover('movie', 1);

    assert.deepEqual(page, { titles: [], totalResults: 0 });
  });
});
