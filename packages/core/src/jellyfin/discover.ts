import type { MetaPreview } from '../db/schemas.js';
import type { AIOStreams } from '../main/index.js';
import type { TMDBMetadata, TMDBTitle } from '../metadata/tmdb.js';
import type { DiscoverFilters } from '../metadata/tmdb-discover.js';
import { baseItem } from './dto.js';
import type { ItemBuildContext } from './dto.js';
import { DISCOVER_VIEW_ID } from './ids.js';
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
