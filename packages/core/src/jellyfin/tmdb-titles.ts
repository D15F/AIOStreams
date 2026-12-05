import pLimit from 'p-limit';
import type { Meta, MetaPreview, UserData } from '../db/schemas.js';
import type { AIOStreams } from '../main/index.js';
import { createLogger } from '../logging/logger.js';
import { TMDBMetadata, type TMDBTitle } from '../metadata/tmdb.js';
import { IdMappingDataset } from '../metadata/id-mappings.js';
import { readEnrichment } from './enrichment.js';
import { providerIdsFor } from './dto.js';

const logger = createLogger('jellyfin');

export const TMDB_IMAGES = 'https://image.tmdb.org/t/p/';
const ID_LOOKUPS = 8;
/* Extra titles asked for, since some map to nothing this setup can open. */
const SPARE = 8;

export function tmdbFor(userData: UserData): TMDBMetadata | null {
  try {
    return new TMDBMetadata({
      accessToken: userData.tmdbAccessToken,
      apiKey: userData.tmdbApiKey,
    });
  } catch {
    return null;
  }
}

export function isoDate(date: string | undefined): string | undefined {
  return date ? `${date}T00:00:00.0000000Z` : undefined;
}

/**
 * The id a TMDB title is opened under, or undefined when nothing here opens it.
 *
 * A movie's id is also what its streams are asked for under, so it goes as
 * tmdb: only when that reaches more stream addons than the IMDb id; addons
 * that declare no id prefixes count for both, and every one reads IMDb ids.
 * A show's streams follow its episodes' ids from the meta addon, so it goes as
 * whichever id a meta addon takes first: IMDb, then TVDB, then TMDB.
 */
export async function handOffId(
  engine: AIOStreams,
  tmdb: TMDBMetadata,
  title: Pick<TMDBTitle, 'mediaType' | 'tmdbId'>
): Promise<string | undefined> {
  const type = title.mediaType === 'movie' ? 'movie' : 'series';
  const tmdbId = `tmdb:${title.tmdbId}`;
  const imdbId = async () =>
    IdMappingDataset.getInstance().imdbIdFor(type, 'tmdb', title.tmdbId) ??
    (await tmdb
      .getImdbId(title.mediaType, title.tmdbId)
      .catch(() => undefined));

  if (type === 'movie') {
    const tmdbOpens = engine.canGetMeta(type, tmdbId);
    if (
      tmdbOpens &&
      engine.streamAddonCount(type, tmdbId) >
        engine.streamAddonCount(type, 'tt0')
    )
      return tmdbId;
    const imdb = engine.canGetMeta(type, 'tt0') ? await imdbId() : undefined;
    return imdb ?? (tmdbOpens ? tmdbId : undefined);
  }

  if (engine.canGetMeta(type, 'tt0')) {
    const imdb = await imdbId();
    if (imdb) return imdb;
  }
  if (engine.canGetMeta(type, 'tvdb:0')) {
    const tvdb = await tmdb.getTvdbId(title.tmdbId).catch(() => undefined);
    if (tvdb) return `tvdb:${tvdb}`;
  }
  return engine.canGetMeta(type, tmdbId) ? tmdbId : undefined;
}

/**
 * TMDB titles as catalog entries under ids this configuration can open (see
 * handOffId). One nothing opens is left out.
 */
export async function titlePreviews(
  engine: AIOStreams,
  tmdb: TMDBMetadata,
  titles: TMDBTitle[]
): Promise<MetaPreview[]> {
  const pool = pLimit(ID_LOOKUPS);
  const previews = await Promise.all(
    titles.map((title) =>
      pool(async (): Promise<MetaPreview | null> => {
        const type = title.mediaType === 'movie' ? 'movie' : 'series';
        const id = await handOffId(engine, tmdb, title);
        if (!id) return null;
        return {
          id,
          type,
          name: title.title,
          poster: title.posterPath
            ? `${TMDB_IMAGES}w500${title.posterPath}`
            : undefined,
          background: title.backdropPath
            ? `${TMDB_IMAGES}w1280${title.backdropPath}`
            : undefined,
          description: title.overview,
          releaseInfo: title.date?.slice(0, 4),
          released: isoDate(title.date),
        } as MetaPreview;
      })
    )
  );
  const found = previews.filter((p): p is MetaPreview => !!p);
  // The user's poster service, as their catalogs get, so a card shows the
  // poster its page will. Previews are updated in place, keeping their order.
  await Promise.all(
    (['movie', 'series'] as const).map((type) =>
      engine.applyPosterService(
        found.filter((p) => p.type === type),
        type
      )
    )
  );
  return found;
}

/**
 * What TMDB recommends alongside a movie or show, or null for the caller to
 * fall back.
 */
export async function recommendedPreviews(
  engine: AIOStreams,
  userData: UserData,
  meta: Meta | MetaPreview,
  kind: 'movie' | 'series',
  limit: number
): Promise<MetaPreview[] | null> {
  const tmdb = tmdbFor(userData);
  if (!tmdb) return null;
  const ids = providerIdsFor(meta, readEnrichment(meta));
  const tmdbId =
    Number(ids.Tmdb) ||
    (ids.Imdb
      ? IdMappingDataset.getInstance().resolve(kind, { imdbId: ids.Imdb })
          .tmdbId
      : undefined);
  if (!tmdbId) return null;
  try {
    const titles = await tmdb.getRecommendations(
      kind === 'movie' ? 'movie' : 'tv',
      tmdbId
    );
    if (!titles.length) return null;
    const previews = await titlePreviews(
      engine,
      tmdb,
      titles.slice(0, limit + SPARE)
    );
    return previews.length ? previews.slice(0, limit) : null;
  } catch (error) {
    logger.debug(
      { tmdbId, err: error instanceof Error ? error.message : String(error) },
      'recommendations failed'
    );
    return null;
  }
}
