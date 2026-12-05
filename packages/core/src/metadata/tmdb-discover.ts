/**
 * What narrows a Discover list, for one kind: TMDB's genre ids differ between
 * movies and shows, so each kind gets its own.
 */
export interface DiscoverFilters {
  /** TMDB genre ids of this kind; a title must have all of them, or with `genresAny` one. */
  genres?: number[];
  genresAny?: boolean;
  /** First and last year of release (movies) or first air date (shows). */
  yearFrom?: number;
  yearTo?: number;
  /** TMDB's 0–10 vote average. */
  minRating?: number;
  minVotes?: number;
  /** ISO 639-1 original language, such as `ja`. */
  language?: string;
  /** TMDB keyword ids; a title must have all of them, or with `keywordsAny` one. */
  keywords?: number[];
  keywordsAny?: boolean;
  /** TMDB watch provider ids; a title on any of them, in `watchRegion`. */
  providers?: number[];
  /** ISO 3166-1 region the providers are looked up in, such as US. */
  watchRegion?: string;
}

/**
 * The fewest votes a listed title has, unless `minVotes` says otherwise.
 * TMDB's popularity rewards fresh activity, so without a floor a filtered list
 * fills with releases almost nobody has rated, and the popular list leads with
 * films not out yet; it also keeps "7+" from meaning one person's 10.
 */
export const DEFAULT_VOTE_FLOOR = 100;

/**
 * TMDB Discover parameters for one kind's list, sorted by popularity, over
 * titles with at least DEFAULT_VOTE_FLOOR votes unless `minVotes` is set (0
 * for none). `today` (YYYY-MM-DD) caps a year range so "this year" leaves out
 * titles not out yet.
 */
export function discoverParams(
  kind: 'movie' | 'tv',
  filters: DiscoverFilters,
  today: string
): Record<string, string> {
  const params: Record<string, string> = { sort_by: 'popularity.desc' };
  const date = kind === 'movie' ? 'primary_release_date' : 'first_air_date';

  // TMDB reads a comma as "and" and a pipe as "or".
  if (filters.genres?.length)
    params.with_genres = filters.genres.join(filters.genresAny ? '|' : ',');
  if (filters.keywords?.length)
    params.with_keywords = filters.keywords.join(
      filters.keywordsAny ? '|' : ','
    );
  if (filters.language) params.with_original_language = filters.language;
  if (filters.providers?.length) {
    params.with_watch_providers = filters.providers.join('|');
    params.watch_region = filters.watchRegion ?? 'US';
    // Subscriptions and free services; renting and buying aren't streaming.
    params.with_watch_monetization_types = 'flatrate|free|ads';
  }

  if (filters.yearFrom) params[`${date}.gte`] = `${filters.yearFrom}-01-01`;
  if (filters.yearTo) {
    const end = `${filters.yearTo}-12-31`;
    params[`${date}.lte`] = end < today ? end : today;
  }

  if (filters.minRating) params['vote_average.gte'] = String(filters.minRating);
  const votes = filters.minVotes ?? DEFAULT_VOTE_FLOOR;
  if (votes > 0) params['vote_count.gte'] = String(votes);
  return params;
}
