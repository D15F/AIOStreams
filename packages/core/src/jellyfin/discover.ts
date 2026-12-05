import type { MetaPreview } from '../db/schemas.js';
import type { AIOStreams } from '../main/index.js';
import type { TMDBMetadata, TMDBTitle } from '../metadata/tmdb.js';
import type { DiscoverFilters } from '../metadata/tmdb-discover.js';
import { baseItem } from './dto.js';
import type { ItemBuildContext } from './dto.js';
import { DISCOVER_VIEW_ID, genreId, hyphenless } from './ids.js';
import { titlePreviews } from './tmdb-titles.js';
import type { JellyfinItem } from './types.js';

/** What TMDB Discover returns on one page. */
export const TMDB_DISCOVER_PAGE_SIZE = 20;

export type DiscoverKind = 'movie' | 'tv';

export type { DiscoverFilters };

export interface DiscoverQuery {
  kinds: DiscoverKind[];
  startIndex: number;
  limit: number;
  /** Each kind's filters, as TMDB's genre ids differ between them. */
  filters?: Partial<Record<DiscoverKind, DiscoverFilters>>;
}

/** The catalog id Discover's genres are listed under. */
export const DISCOVER_GENRE_CATALOG = 'discover';

export function stremioTypeOf(kind: DiscoverKind): 'movie' | 'series' {
  return kind === 'movie' ? 'movie' : 'series';
}

/** TMDB's genres for each kind, as the Jellyfin genre list shows them. */
export async function discoverGenres(
  tmdb: TMDBMetadata,
  kinds: DiscoverKind[]
): Promise<{ type: 'movie' | 'series'; catalogId: string; genre: string }[]> {
  const lists = await Promise.all(kinds.map((k) => tmdb.getGenres(k)));
  const seen = new Set<string>();
  return lists.flatMap((genres, i) =>
    genres.flatMap((g) => {
      // With both kinds, a name they share is listed once.
      if (seen.has(g.name)) return [];
      seen.add(g.name);
      return [
        {
          type: stremioTypeOf(kinds[i]),
          catalogId: DISCOVER_GENRE_CATALOG,
          genre: g.name,
        },
      ];
    })
  );
}

/** Discover's filters as a request carries them, before they're TMDB ids. */
export interface DiscoverRequest {
  /** Genre names, and Jellyfin genre ids from Discover's genre list. */
  genres: string[];
  genreIds: string[];
  /** A title needs one of the genres rather than all of them. */
  genresAny?: boolean;
  years: number[];
  minRating?: number;
  minVotes?: number;
  language?: string;
  keywords: number[];
  /** A title needs one of the keywords rather than all of them. */
  keywordsAny?: boolean;
  /** TMDB watch provider ids, and the region (ISO 3166-1) they're in. */
  providers?: number[];
  watchRegion?: string;
}

/**
 * Each kind's filters, and the kinds that can match at all: a genre one kind
 * lacks (TMDB has no Horror for shows) leaves that kind out.
 */
export async function discoverFiltersFor(
  tmdb: TMDBMetadata,
  kinds: DiscoverKind[],
  req: DiscoverRequest
): Promise<{
  kinds: DiscoverKind[];
  filters: Partial<Record<DiscoverKind, DiscoverFilters>>;
}> {
  const base: DiscoverFilters = {
    ...(req.years.length && {
      yearFrom: Math.min(...req.years),
      yearTo: Math.max(...req.years),
    }),
    ...(req.minRating && { minRating: req.minRating }),
    ...(req.minVotes !== undefined && { minVotes: req.minVotes }),
    ...(req.language && { language: req.language }),
    ...(req.keywords.length && {
      keywords: req.keywords,
      ...(req.keywordsAny && { keywordsAny: true }),
    }),
    ...(req.providers?.length && {
      providers: req.providers,
      ...(req.watchRegion && { watchRegion: req.watchRegion }),
    }),
  };
  if (!req.genres.length && !req.genreIds.length) {
    return {
      kinds,
      filters: Object.fromEntries(kinds.map((k) => [k, base])),
    };
  }

  // The genres asked for, by name: an id is looked up in both kinds' lists,
  // since it names the kind whose list it was picked from.
  const lists = {
    movie: await tmdb.getGenres('movie'),
    tv: await tmdb.getGenres('tv'),
  };
  const wantedIds = new Set(req.genreIds.map(hyphenless));
  const names = new Set(req.genres.map((n) => n.toLowerCase()));
  for (const kind of ['movie', 'tv'] as const) {
    for (const g of lists[kind]) {
      const id = genreId(stremioTypeOf(kind), DISCOVER_GENRE_CATALOG, g.name);
      if (wantedIds.has(hyphenless(id))) names.add(g.name.toLowerCase());
    }
  }

  const matching: DiscoverKind[] = [];
  const filters: Partial<Record<DiscoverKind, DiscoverFilters>> = {};
  for (const kind of kinds) {
    const ids = [...names].map(
      (n) => lists[kind].find((g) => g.name.toLowerCase() === n)?.id
    );
    if (!ids.length || ids.some((id) => id === undefined)) continue;
    matching.push(kind);
    filters[kind] = {
      ...base,
      genres: ids as number[],
      ...(req.genresAny && ids.length > 1 && { genresAny: true }),
    };
  }
  return { kinds: matching, filters };
}

/**
 * Only the AIOStreams apps are offered Discover: Jellyfin clients such as
 * Infuse and Kodi walk every library to its end, and this one is TMDB-sized.
 */
export function offersDiscover(clientName: string): boolean {
  return /^AIOStreams\b/i.test(clientName);
}

/** The Discover library: movies and shows straight from TMDB. */
export function buildDiscoverView(ctx: ItemBuildContext): JellyfinItem {
  return {
    ...baseItem(ctx, DISCOVER_VIEW_ID, 'Discover', 'UserView', true),
    CollectionType: 'mixed',
    DisplayPreferencesId: DISCOVER_VIEW_ID,
    aiostreams: { discover: true, exactTotal: true },
    _aio: { descriptor: { k: 'discover' } },
  };
}

/**
 * Marks items listed from TMDB: their page fills in from the meta addon, whose
 * art may differ, so a client shouldn't stand the listing's art in for it.
 */
export function markTmdbListed(items: JellyfinItem[]): JellyfinItem[] {
  return items.map((item) => ({
    ...item,
    aiostreams: {
      ...(item.aiostreams as Record<string, unknown> | undefined),
      tmdbListed: true,
    },
  }));
}

/**
 * The titles from `startIndex` to `startIndex + limit` of TMDB's list, as
 * previews this setup can open, and TMDB's total. Paging is by TMDB position,
 * so a title nothing here opens leaves a gap rather than shifting the pages
 * after it, and the caller advances by its own offset.
 *
 * With both kinds, each kind gives half the window and the halves are merged
 * by popularity.
 */
export async function discoverPage(
  engine: AIOStreams,
  tmdb: TMDBMetadata,
  q: DiscoverQuery
): Promise<{ previews: MetaPreview[]; total: number }> {
  const kinds: DiscoverKind[] = q.kinds.length ? q.kinds : ['movie', 'tv'];
  const share = kinds.length;
  const windows = await Promise.all(
    kinds.map((kind) =>
      discoverWindow(
        tmdb,
        kind,
        Math.floor(q.startIndex / share),
        Math.ceil(q.limit / share),
        q.filters?.[kind] ?? {}
      )
    )
  );
  const titles = windows
    .flatMap((w) => w.titles)
    .sort((a, b) => b.popularity - a.popularity);
  return {
    previews: await titlePreviews(engine, tmdb, titles),
    total: windows.reduce((sum, w) => sum + w.total, 0),
  };
}

async function discoverWindow(
  tmdb: TMDBMetadata,
  kind: DiscoverKind,
  start: number,
  count: number,
  filters: DiscoverFilters
): Promise<{ titles: TMDBTitle[]; total: number }> {
  const first = Math.floor(start / TMDB_DISCOVER_PAGE_SIZE) + 1;
  const firstPage = await tmdb.discover(kind, first, filters);
  const end = Math.min(start + count, firstPage.totalResults);
  if (start >= end) return { titles: [], total: firstPage.totalResults };

  const last = Math.floor((end - 1) / TMDB_DISCOVER_PAGE_SIZE) + 1;
  const rest = await Promise.all(
    Array.from({ length: last - first }, (_, i) =>
      tmdb.discover(kind, first + 1 + i, filters)
    )
  );
  const offset = (first - 1) * TMDB_DISCOVER_PAGE_SIZE;
  const titles = [firstPage, ...rest]
    .flatMap((p) => p.titles)
    .slice(start - offset, end - offset);
  return { titles, total: firstPage.totalResults };
}
