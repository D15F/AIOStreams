/**
 * What narrows a Discover list, for one kind: TMDB's genre ids differ between
 * movies and shows, so each kind gets its own.
 */
export interface DiscoverFilters {
  /** TMDB genre ids of this kind; a title must have all of them. */
  genres?: number[];
  /** First and last year of release (movies) or first air date (shows). */
  yearFrom?: number;
  yearTo?: number;
  /** TMDB's 0–10 vote average. */
  minRating?: number;
  minVotes?: number;
  /** ISO 639-1 original language, such as `ja`. */
  language?: string;
  /** TMDB keyword ids; a title must have all of them. */
  keywords?: number[];
}

/**
 * The fewest votes a rating floor counts, unless a floor of its own is set:
 * without one, "7+" fills with titles one person rated 10.
 */
export const RATING_VOTE_FLOOR = 50;

/**
 * TMDB Discover parameters for one kind's list, sorted by popularity. With no
 * filters, the list is TMDB's own. `today` (YYYY-MM-DD) caps a year range so
 * "this year" leaves out titles not out yet.
 */
export function discoverParams(
  kind: 'movie' | 'tv',
  filters: DiscoverFilters,
  today: string
): Record<string, string> {
  const params: Record<string, string> = { sort_by: 'popularity.desc' };
  const date = kind === 'movie' ? 'primary_release_date' : 'first_air_date';

  if (filters.genres?.length) params.with_genres = filters.genres.join(',');
  if (filters.keywords?.length)
    params.with_keywords = filters.keywords.join(',');
  if (filters.language) params.with_original_language = filters.language;

  if (filters.yearFrom) params[`${date}.gte`] = `${filters.yearFrom}-01-01`;
  if (filters.yearTo) {
    const end = `${filters.yearTo}-12-31`;
    params[`${date}.lte`] = end < today ? end : today;
  }

  if (filters.minRating) {
    params['vote_average.gte'] = String(filters.minRating);
    params['vote_count.gte'] = String(filters.minVotes ?? RATING_VOTE_FLOOR);
  } else if (filters.minVotes) {
    params['vote_count.gte'] = String(filters.minVotes);
  }
  return params;
}
