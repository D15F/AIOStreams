import { t } from '@lingui/core/macro';
import { GENRE_SEPARATOR } from './filters';

/**
 * Discover's anime filters as the address keeps them. They're AniList's and
 * never mix with the TMDB ones; switching between Anime and Movies or Shows
 * starts the other set afresh.
 */
export interface AnimeFilterState {
  genres: string[];
  /** AniList matches every genre asked for and has no "any of". */
  genreMode: 'single' | 'and';
  tags: string[];
  season?: AnimeSeason;
  year?: string;
  format?: AnimeFormatChoice;
  adult: boolean;
  hideMature: boolean;
}

export type AnimeSeason = 'WINTER' | 'SPRING' | 'SUMMER' | 'FALL';
export type AnimeFormatChoice = 'TV' | 'MOVIE' | 'OTHER';

export const ANIME_FILTER_PARAMS = [
  'agenres',
  'agmode',
  'atags',
  'season',
  'ayear',
  'aformat',
  'adult',
  'mature',
];

export function animeSeasons() {
  return [
    { value: 'WINTER' as const, label: t`Winter` },
    { value: 'SPRING' as const, label: t`Spring` },
    { value: 'SUMMER' as const, label: t`Summer` },
    { value: 'FALL' as const, label: t`Fall` },
  ];
}

export function animeFormats() {
  return [
    { value: 'TV' as const, label: t`TV` },
    { value: 'MOVIE' as const, label: t`Movies` },
    { value: 'OTHER' as const, label: t`OVA, ONA & specials` },
  ];
}

/** AniList's formats behind each choice. */
const FORMATS: Record<AnimeFormatChoice, string> = {
  TV: 'TV,TV_SHORT',
  MOVIE: 'MOVIE',
  OTHER: 'OVA,ONA,SPECIAL',
};

/** Years offered for a season, newest first: next year (seasons announced ahead) back to 1970. */
export function animeYears(now = new Date()): string[] {
  const last = now.getFullYear() + 1;
  return Array.from({ length: last - 1969 }, (_, i) => String(last - i));
}

const split = (value: string | undefined) =>
  (value ?? '').split(GENRE_SEPARATOR).filter(Boolean);

export function readAnimeFilters(
  get: (name: string) => string | undefined
): AnimeFilterState {
  const genres = split(get('agenres'));
  const season = get('season');
  const format = get('aformat');
  return {
    genres,
    genreMode: get('agmode') === 'and' || genres.length > 1 ? 'and' : 'single',
    tags: split(get('atags')),
    season: animeSeasons().some((s) => s.value === season)
      ? (season as AnimeSeason)
      : undefined,
    year: get('ayear'),
    format:
      format === 'TV' || format === 'MOVIE' || format === 'OTHER'
        ? format
        : undefined,
    adult: get('adult') === '1',
    hideMature: get('mature') === 'hide',
  };
}

/** The server's parameters for the anime list. */
export function animeQuery(
  f: AnimeFilterState
): Record<string, string | undefined> {
  return {
    DiscoverSource: 'anime',
    AnimeGenres: f.genres.length ? f.genres.join(GENRE_SEPARATOR) : undefined,
    AnimeTags: f.tags.length ? f.tags.join(GENRE_SEPARATOR) : undefined,
    AnimeSeason: f.season,
    AnimeYear: f.year,
    AnimeFormats: f.format ? FORMATS[f.format] : undefined,
    AnimeAdult: f.adult ? 'true' : undefined,
    AnimeHideMature: f.hideMature ? 'true' : undefined,
  };
}

/** One removable pill per anime filter in use. */
export function animePills(
  f: AnimeFilterState
): { key: string; label: string; param: string; value?: string }[] {
  const without = (list: string[], item: string) =>
    list.filter((x) => x !== item).join(GENRE_SEPARATOR) || undefined;
  const pills: { key: string; label: string; param: string; value?: string }[] =
    [
      ...f.genres.map((g) => ({
        key: `agenre:${g}`,
        label: g,
        param: 'agenres',
        value: without(f.genres, g),
      })),
      ...f.tags.map((tag) => ({
        key: `atag:${tag}`,
        label: tag,
        param: 'atags',
        value: without(f.tags, tag),
      })),
    ];
  const season = animeSeasons().find((s) => s.value === f.season);
  if (season)
    pills.push({ key: 'season', label: season.label, param: 'season' });
  if (f.year) pills.push({ key: 'ayear', label: f.year, param: 'ayear' });
  const format = animeFormats().find((x) => x.value === f.format);
  if (format)
    pills.push({ key: 'aformat', label: format.label, param: 'aformat' });
  if (f.adult)
    pills.push({ key: 'adult', label: t`Adult titles`, param: 'adult' });
  if (f.hideMature)
    pills.push({ key: 'mature', label: t`No mature themes`, param: 'mature' });
  return pills;
}
