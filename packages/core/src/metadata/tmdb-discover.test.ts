import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { discoverParams, DEFAULT_VOTE_FLOOR } from './tmdb-discover.js';

const TODAY = '2026-12-05';

describe('discoverParams', () => {
  it('lists by popularity over titles with enough votes', () => {
    assert.deepEqual(discoverParams('tv', {}, TODAY), {
      sort_by: 'popularity.desc',
      'vote_count.gte': String(DEFAULT_VOTE_FLOOR),
    });
  });

  it('drops the vote floor when asked to', () => {
    assert.equal(
      discoverParams('movie', { minVotes: 0 }, TODAY)['vote_count.gte'],
      undefined
    );
  });

  it('needs every genre and keyword', () => {
    const params = discoverParams(
      'movie',
      { genres: [28, 878], keywords: [9715, 4379] },
      TODAY
    );
    assert.equal(params.with_genres, '28,878');
    assert.equal(params.with_keywords, '9715,4379');
  });

  it('filters movies by release date and shows by first air date', () => {
    const range = { yearFrom: 1990, yearTo: 1999 };
    assert.equal(
      discoverParams('movie', range, TODAY)['primary_release_date.gte'],
      '1990-01-01'
    );
    assert.equal(
      discoverParams('tv', range, TODAY)['first_air_date.lte'],
      '1999-12-31'
    );
  });

  it('ends a range that reaches this year at today', () => {
    const params = discoverParams(
      'movie',
      { yearFrom: 2026, yearTo: 2026 },
      TODAY
    );
    assert.equal(params['primary_release_date.lte'], TODAY);
  });

  it('counts a rating only over enough votes', () => {
    const params = discoverParams('movie', { minRating: 7 }, TODAY);
    assert.equal(params['vote_average.gte'], '7');
    assert.equal(params['vote_count.gte'], String(DEFAULT_VOTE_FLOOR));
  });

  it('keeps a vote floor that was set', () => {
    assert.equal(
      discoverParams('tv', { minRating: 8, minVotes: 1000 }, TODAY)[
        'vote_count.gte'
      ],
      '1000'
    );
    assert.equal(
      discoverParams('tv', { minVotes: 100 }, TODAY)['vote_count.gte'],
      '100'
    );
  });

  it('needs one genre of several when matching any', () => {
    assert.equal(
      discoverParams('movie', { genres: [16, 99], genresAny: true }, TODAY)
        .with_genres,
      '16|99'
    );
  });

  it('needs one keyword of several when matching any', () => {
    assert.equal(
      discoverParams('tv', { keywords: [1, 2], keywordsAny: true }, TODAY)
        .with_keywords,
      '1|2'
    );
  });

  it('finds titles on any of the services, in the region, to stream', () => {
    const params = discoverParams(
      'tv',
      { providers: [8, 337], watchRegion: 'GB' },
      TODAY
    );
    assert.equal(params.with_watch_providers, '8|337');
    assert.equal(params.watch_region, 'GB');
    assert.equal(params.with_watch_monetization_types, 'flatrate|free|ads');
  });

  it('filters by original language', () => {
    assert.equal(
      discoverParams('tv', { language: 'ja' }, TODAY).with_original_language,
      'ja'
    );
  });
});
