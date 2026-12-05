import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ANILIST_PAGE_SIZE,
  ANILIST_TOTAL_CAP,
  anilistVariables,
  parsePage,
} from './anilist.js';

describe('anilistVariables', () => {
  it('asks for a page of trending, non-explicit anime by default', () => {
    assert.deepEqual(anilistVariables({}, 2), {
      page: 2,
      perPage: ANILIST_PAGE_SIZE,
      sort: ['TRENDING_DESC', 'POPULARITY_DESC'],
      isAdult: false,
    });
  });

  it('includes explicit titles only when asked', () => {
    assert.equal(anilistVariables({ adult: true }, 1).isAdult, undefined);
  });

  it('leaves out mature themes when asked', () => {
    const vars = anilistVariables({ hideMature: true }, 1);
    assert.deepEqual(vars.genre_not_in, ['Ecchi']);
    assert.deepEqual(vars.tag_not_in, ['Nudity', 'Gore']);
  });

  it('gives the same filters the same variables, whatever their order', () => {
    assert.deepEqual(
      anilistVariables(
        { genres: ['Romance', 'Drama'], tags: ['Time Skip'], minTagRank: 63 },
        1
      ),
      anilistVariables(
        {
          genres: ['Drama', 'Romance', 'Drama'],
          tags: ['Time Skip'],
          minTagRank: 58,
        },
        1
      )
    );
  });

  it('sends a tag rank only with tags', () => {
    assert.equal(
      anilistVariables({ minTagRank: 60 }, 1).minimumTagRank,
      undefined
    );
    assert.equal(
      anilistVariables({ tags: ['Isekai'], minTagRank: 60 }, 1).minimumTagRank,
      60
    );
  });

  it('filters by season, year and format', () => {
    const vars = anilistVariables(
      { season: 'FALL', seasonYear: 2026, formats: ['TV', 'MOVIE'] },
      1
    );
    assert.equal(vars.season, 'FALL');
    assert.equal(vars.seasonYear, 2026);
    assert.deepEqual(vars.format_in, ['MOVIE', 'TV']);
  });
});

describe('parsePage', () => {
  it('reads entries, preferring English titles, and caps the total', () => {
    const page = parsePage({
      data: {
        Page: {
          pageInfo: { total: 5000, hasNextPage: true },
          media: [
            {
              id: 16498,
              idMal: 16498,
              format: 'TV',
              seasonYear: 2013,
              averageScore: 85,
              genres: ['Action', 'Drama'],
              title: {
                english: 'Attack on Titan',
                romaji: 'Shingeki no Kyojin',
              },
              coverImage: { extraLarge: 'https://s4.anilist.co/x.jpg' },
            },
            { id: 1, title: { english: null, romaji: 'Romaji Only' } },
          ],
        },
      },
    });
    assert.equal(page.total, ANILIST_TOTAL_CAP);
    assert.equal(page.hasNextPage, true);
    assert.deepEqual(page.entries[0], {
      id: 16498,
      malId: 16498,
      format: 'TV',
      title: 'Attack on Titan',
      year: 2013,
      cover: 'https://s4.anilist.co/x.jpg',
      score: 85,
      genres: ['Action', 'Drama'],
    });
    assert.equal(page.entries[1].title, 'Romaji Only');
  });
});
