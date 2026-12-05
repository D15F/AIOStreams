import { z } from 'zod';
import { Cache, makeRequest } from '../utils/index.js';
import { createRateLimiter } from './rate-limit.js';

const ANILIST_URL = 'https://graphql.anilist.co';
/** AniList's largest page. */
export const ANILIST_PAGE_SIZE = 50;
/** AniList stops counting here: pageInfo.total is never above it. */
export const ANILIST_TOTAL_CAP = 5000;
const PAGE_CACHE_TTL = 60 * 60; // 1 hour, trending shifts through the day

/**
 * AniList allows 30 requests a minute per IP (degraded from 90), shared by
 * everyone on this server, so stay under it with room for a retry.
 */
const anilistRateLimit = createRateLimiter({ perSecond: 25 / 60, burst: 5 });

/** Explicit content and the themes "Hide mature themes" leaves out. */
const MATURE_GENRES = ['Ecchi'];
const MATURE_TAGS = ['Nudity', 'Gore'];

export type AniListSeason = 'WINTER' | 'SPRING' | 'SUMMER' | 'FALL';
export type AniListFormat =
  'TV' | 'TV_SHORT' | 'MOVIE' | 'SPECIAL' | 'OVA' | 'ONA' | 'MUSIC';

export interface AniListFilters {
  /** AniList genre names; an entry must have all of them. */
  genres?: string[];
  /** AniList tag names; an entry must have all of them. */
  tags?: string[];
  /** How strongly a tag must apply, 0–100. */
  minTagRank?: number;
  season?: AniListSeason;
  seasonYear?: number;
  formats?: AniListFormat[];
  /** Explicit titles too; AniList's isAdult marks only those. */
  adult?: boolean;
  /** Leave out Ecchi and titles tagged Nudity or Gore. */
  hideMature?: boolean;
}

export interface AniListEntry {
  id: number;
  malId?: number;
  format?: AniListFormat;
  title: string;
  year?: number;
  cover?: string;
  /** 0–100. */
  score?: number;
  genres: string[];
}

export interface AniListPage {
  entries: AniListEntry[];
  /** Capped at ANILIST_TOTAL_CAP. */
  total: number;
  hasNextPage: boolean;
}

const QUERY = `query (
  $page: Int, $perPage: Int, $sort: [MediaSort], $isAdult: Boolean,
  $genre_in: [String], $genre_not_in: [String],
  $tag_in: [String], $tag_not_in: [String], $minimumTagRank: Int,
  $season: MediaSeason, $seasonYear: Int, $format_in: [MediaFormat]
) {
  Page(page: $page, perPage: $perPage) {
    pageInfo { total hasNextPage }
    media(
      type: ANIME, sort: $sort, isAdult: $isAdult,
      genre_in: $genre_in, genre_not_in: $genre_not_in,
      tag_in: $tag_in, tag_not_in: $tag_not_in, minimumTagRank: $minimumTagRank,
      season: $season, seasonYear: $seasonYear, format_in: $format_in
    ) {
      id idMal format seasonYear averageScore genres
      title { english romaji }
      coverImage { extraLarge }
    }
  }
}`;

const PageSchema = z.object({
  data: z.object({
    Page: z.object({
      pageInfo: z.object({
        total: z.number().nullable().optional(),
        hasNextPage: z.boolean().nullable().optional(),
      }),
      media: z.array(
        z.looseObject({
          id: z.number(),
          idMal: z.number().nullable().optional(),
          format: z.string().nullable().optional(),
          seasonYear: z.number().nullable().optional(),
          averageScore: z.number().nullable().optional(),
          genres: z.array(z.string()).nullable().optional(),
          title: z.object({
            english: z.string().nullable().optional(),
            romaji: z.string().nullable().optional(),
          }),
          coverImage: z
            .object({ extraLarge: z.string().nullable().optional() })
            .nullable()
            .optional(),
        })
      ),
    }),
  }),
});

const sorted = (list?: string[]) =>
  list?.length ? [...new Set(list)].sort() : undefined;

/**
 * GraphQL variables for one page of trending anime. Lists are sorted and the
 * tag rank rounded to tens, so the same filters from anyone share one cache
 * entry.
 */
export function anilistVariables(
  filters: AniListFilters,
  page: number
): Record<string, unknown> {
  const genres = sorted(filters.genres);
  const tags = sorted(filters.tags);
  const vars: Record<string, unknown> = {
    page,
    perPage: ANILIST_PAGE_SIZE,
    sort: ['TRENDING_DESC', 'POPULARITY_DESC'],
    isAdult: filters.adult ? undefined : false,
    genre_in: genres,
    genre_not_in: filters.hideMature ? MATURE_GENRES : undefined,
    tag_in: tags,
    tag_not_in: filters.hideMature ? MATURE_TAGS : undefined,
    minimumTagRank:
      tags && filters.minTagRank !== undefined
        ? Math.round(filters.minTagRank / 10) * 10
        : undefined,
    season: filters.season,
    seasonYear: filters.seasonYear,
    format_in: sorted(filters.formats),
  };
  return Object.fromEntries(
    Object.entries(vars).filter(([, v]) => v !== undefined)
  );
}

const pageCache = Cache.getInstance<string, AniListPage>('anilist_discover');

/** One page of trending anime from AniList, cached for an hour across users. */
export async function anilistPage(
  filters: AniListFilters,
  page: number
): Promise<AniListPage> {
  const variables = anilistVariables(filters, page);
  return pageCache.wrap(
    () => fetchPage(variables),
    JSON.stringify(variables),
    PAGE_CACHE_TTL
  );
}

async function fetchPage(
  variables: Record<string, unknown>
): Promise<AniListPage> {
  await anilistRateLimit();
  const response = await makeRequest(ANILIST_URL, {
    method: 'POST',
    timeout: 10000,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query: QUERY, variables }),
  });
  if (!response.ok) {
    throw new Error(`AniList request failed: ${response.status}`);
  }
  return parsePage(await response.json());
}

export function parsePage(json: unknown): AniListPage {
  const { pageInfo, media } = PageSchema.parse(json).data.Page;
  return {
    entries: media.map((m) => ({
      id: m.id,
      malId: m.idMal ?? undefined,
      format: (m.format ?? undefined) as AniListFormat | undefined,
      title: m.title.english ?? m.title.romaji ?? String(m.id),
      year: m.seasonYear ?? undefined,
      cover: m.coverImage?.extraLarge ?? undefined,
      score: m.averageScore ?? undefined,
      genres: m.genres ?? [],
    })),
    total: Math.min(pageInfo.total ?? 0, ANILIST_TOTAL_CAP),
    hasNextPage: pageInfo.hasNextPage ?? false,
  };
}

const LIST_CACHE_TTL = 24 * 60 * 60; // 1 day, AniList's genres and tags rarely change
const listCache = Cache.getInstance<string, AniListTag[] | string[]>(
  'anilist_lists'
);

export interface AniListTag {
  name: string;
  category: string;
  /** Explicit: shown only with adult titles on. */
  adult: boolean;
}

const ListsSchema = z.object({
  data: z.object({
    GenreCollection: z.array(z.string()),
    MediaTagCollection: z.array(
      z.looseObject({
        name: z.string(),
        category: z.string().nullable().optional(),
        isAdult: z.boolean().nullable().optional(),
      })
    ),
  }),
});

async function fetchLists(): Promise<{ genres: string[]; tags: AniListTag[] }> {
  await anilistRateLimit();
  const response = await makeRequest(ANILIST_URL, {
    method: 'POST',
    timeout: 10000,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      query:
        'query { GenreCollection MediaTagCollection { name category isAdult } }',
    }),
  });
  if (!response.ok) {
    throw new Error(`AniList request failed: ${response.status}`);
  }
  const { GenreCollection, MediaTagCollection } = ListsSchema.parse(
    await response.json()
  ).data;
  return {
    genres: GenreCollection,
    tags: MediaTagCollection.map((t) => ({
      name: t.name,
      category: t.category ?? '',
      adult: t.isAdult ?? false,
    })),
  };
}

async function lists() {
  const [genres, tags] = await Promise.all([
    listCache.get('genres') as Promise<string[] | undefined>,
    listCache.get('tags') as Promise<AniListTag[] | undefined>,
  ]);
  if (genres && tags) return { genres, tags };
  const fresh = await fetchLists();
  await Promise.all([
    listCache.set('genres', fresh.genres, LIST_CACHE_TTL),
    listCache.set('tags', fresh.tags, LIST_CACHE_TTL),
  ]);
  return fresh;
}

/** AniList's genres, leaving out the explicit one unless adult titles are on. */
export async function anilistGenres(adult = false): Promise<string[]> {
  const { genres } = await lists();
  return adult ? genres : genres.filter((g) => g !== 'Hentai');
}

/** AniList's tags whose name contains `query`, at most `limit`, explicit ones only with adult titles on. */
export async function searchAnilistTags(
  query: string,
  adult = false,
  limit = 10
): Promise<AniListTag[]> {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const { tags } = await lists();
  return tags
    .filter((t) => (adult || !t.adult) && t.name.toLowerCase().includes(q))
    .sort(
      (a, b) =>
        Number(b.name.toLowerCase().startsWith(q)) -
          Number(a.name.toLowerCase().startsWith(q)) ||
        a.name.localeCompare(b.name)
    )
    .slice(0, limit);
}
