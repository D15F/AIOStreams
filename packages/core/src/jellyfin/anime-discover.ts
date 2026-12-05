import type { MetaPreview } from '../db/schemas.js';
import type { AIOStreams } from '../main/index.js';
import { AnimeDatabase } from '../anime-database/index.js';
import type { AnimeEntry } from '../anime-database/types.js';
import {
  anilistPage,
  type AniListEntry,
  type AniListFilters,
  type AniListPage,
} from '../metadata/anilist.js';

export {
  anilistGenres,
  searchAnilistTags,
  type AniListFilters,
  type AniListFormat,
  type AniListSeason,
} from '../metadata/anilist.js';

/**
 * How deep a list is walked: past this many AniList pages a request stops
 * rather than spend the server's AniList budget (25 a minute) on one scroll.
 */
const MAX_PAGES = 40;

export interface AnimeDiscoverQuery {
  filters: AniListFilters;
  startIndex: number;
  limit: number;
}

export interface AnimeDiscoverDeps {
  page?: (filters: AniListFilters, page: number) => Promise<AniListPage>;
  lookup?: (anilistId: number) => Promise<AnimeEntry | null>;
}

/**
 * Whether an AniList entry is a film of its own: AniList calls some specials
 * and recaps MOVIE where TMDB and TVDB file them as season 0 of the show, and
 * those fold into the show.
 */
function isFilm(ani: AniListEntry, entry: AnimeEntry | null): boolean {
  if (ani.format !== 'MOVIE') return false;
  return entry?.tmdb?.seasonNumber == null && entry?.tvdb?.seasonNumber == null;
}

/**
 * The id an AniList entry opens under, and as what, or undefined when nothing
 * here opens it. As for TMDB titles: a film goes as tmdb: only when that
 * reaches more stream addons than its IMDb id, and a show as IMDb, then TVDB,
 * then TMDB, whichever a meta addon takes first, so every season of a show
 * lands on the same id. Entries no show id maps go under kitsu: or anilist:
 * for a meta addon that reads those.
 */
export function animeHandOff(
  engine: AIOStreams,
  ani: AniListEntry,
  entry: AnimeEntry | null
): { id: string; type: 'movie' | 'series' } | undefined {
  const film = isFilm(ani, entry);
  const type = film ? 'movie' : 'series';
  const m = entry?.mappings;
  const imdb = entry?.imdb?.id ?? m?.imdbId ?? undefined;
  const tmdb = m?.themoviedbId ? `tmdb:${m.themoviedbId}` : undefined;
  const tvdb = m?.thetvdbId ? `tvdb:${m.thetvdbId}` : undefined;
  const opens = (id?: string): id is string =>
    !!id && engine.canGetMeta(type, id);

  if (film) {
    if (
      opens(tmdb) &&
      engine.streamAddonCount(type, tmdb) > engine.streamAddonCount(type, 'tt0')
    )
      return { id: tmdb, type };
    if (opens(imdb)) return { id: imdb, type };
    if (opens(tmdb)) return { id: tmdb, type };
  } else {
    for (const id of [imdb, tvdb, tmdb]) if (opens(id)) return { id, type };
  }

  const kitsu = m?.kitsuId ? `kitsu:${m.kitsuId}` : undefined;
  if (opens(kitsu)) return { id: kitsu, type };
  const anilist = `anilist:${ani.id}`;
  return opens(anilist) ? { id: anilist, type } : undefined;
}

/**
 * Anime by AniList's trending order, one card per show: every AniList entry
 * (season, cour, special) that lands on a show's id shows as that show, at
 * the place of its best-ranked entry, under the show's own title.
 *
 * Positions count shows, not AniList entries, so a page is read from the
 * start of the list; AniList's pages are cached, so only new ones cost a
 * request. The total is known only once the list has been read to its end.
 */
export async function animeDiscoverPage(
  engine: AIOStreams,
  q: AnimeDiscoverQuery,
  deps: AnimeDiscoverDeps = {}
): Promise<{ previews: MetaPreview[]; total?: number }> {
  const page = deps.page ?? anilistPage;
  const lookup =
    deps.lookup ??
    ((id: number) => AnimeDatabase.getInstance().getEntryById('anilistId', id));

  const shows: MetaPreview[] = [];
  const seen = new Set<string>();
  const want = q.startIndex + q.limit;
  let ended = false;
  for (let n = 1; n <= MAX_PAGES && shows.length < want; n++) {
    const result = await page(q.filters, n);
    const entries = await Promise.all(
      result.entries.map(async (ani) => ({
        ani,
        entry: await lookup(ani.id).catch(() => null),
      }))
    );
    for (const { ani, entry } of entries) {
      const handOff = animeHandOff(engine, ani, entry);
      if (!handOff || seen.has(handOff.id)) continue;
      seen.add(handOff.id);
      shows.push({
        id: handOff.id,
        type: handOff.type,
        // A show under its own name, not its season's ("Season 3").
        name:
          (handOff.type === 'series' ? entry?.imdb?.title : undefined) ??
          ani.title,
        poster: ani.cover,
        releaseInfo: ani.year ? String(ani.year) : undefined,
      } as MetaPreview);
    }
    if (!result.hasNextPage) {
      ended = true;
      break;
    }
  }

  // Past the depth limit the list ends where it got to, rather than paging
  // on through nothing.
  if (shows.length < want) ended = true;
  const previews = shows.slice(q.startIndex, want);
  // The user's poster service, as for TMDB titles; AniList covers stay where
  // it has none.
  await Promise.all(
    (['movie', 'series'] as const).map((type) =>
      engine.applyPosterService(
        previews.filter((p) => p.type === type),
        type
      )
    )
  );
  return { previews, total: ended ? shows.length : undefined };
}
