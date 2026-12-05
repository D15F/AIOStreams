import { t } from '@lingui/core/macro';

/**
 * Discover's filters as the address keeps them. Values stay strings so the
 * address round-trips; `toQuery` turns them into the server's parameters.
 */
export interface DiscoverFilterState {
  /** Genre names, picked from the current kind's list. */
  genres: string[];
  /**
   * How genres combine: one at a time, any of several, or all of several.
   * Several genres from before the choice existed read as all.
   */
  genreMode: GenreMode;
  /** A DECADES id. */
  years?: string;
  /** A RATINGS value. */
  rating?: string;
  /** A VOTES value; unset means the server's floor of 100. */
  votes?: string;
  /** An ISO 639-1 code from LANGUAGES. */
  lang?: string;
  /** TMDB keywords, kept with their names so pills need no lookup. */
  keywords: { id: number; name: string }[];
  /** A title needs one keyword rather than all of them. */
  keywordsAny: boolean;
  /** Streaming services, by TMDB id with names; a title on any of them. */
  providers: { id: number; name: string }[];
}

/** The address parameters filters live in, so "Clear all" knows them all. */
export const FILTER_PARAMS = [
  'genres',
  'gmode',
  'years',
  'rating',
  'votes',
  'lang',
  'kw',
  'kwany',
  'prov',
];

/**
 * The region streaming services are looked up in: the device's own, as set
 * in its language and region settings, else the US.
 */
export function watchRegion(): string {
  try {
    return new Intl.Locale(navigator.language).maximize().region ?? 'US';
  } catch {
    return 'US';
  }
}

/** Between an id and its name in the address (keywords, services). */
const NAME_SEPARATOR = '~';

/** The address form of picked keywords or services: id~name, separated as genres are. */
export function namedParam(
  keywords: { id: number; name: string }[]
): string | undefined {
  return keywords.length
    ? keywords
        .map((k) => `${k.id}${NAME_SEPARATOR}${k.name.replace(/[|~]/g, ' ')}`)
        .join(GENRE_SEPARATOR)
    : undefined;
}

function readNamed(value: string | undefined) {
  return (value ?? '').split(GENRE_SEPARATOR).flatMap((part) => {
    const at = part.indexOf(NAME_SEPARATOR);
    const id = Number(at < 0 ? part : part.slice(0, at));
    if (!Number.isInteger(id) || id <= 0) return [];
    return [{ id, name: at < 0 ? String(id) : part.slice(at + 1) }];
  });
}

export const GENRE_SEPARATOR = '|';

export type GenreMode = 'single' | 'or' | 'and';

export function decades(now = new Date()) {
  const year = now.getFullYear();
  return [
    { id: 'this', label: t`This year`, from: year, to: year },
    { id: '2020s', label: '2020s', from: 2020, to: 2029 },
    { id: '2010s', label: '2010s', from: 2010, to: 2019 },
    { id: '2000s', label: '2000s', from: 2000, to: 2009 },
    { id: '1990s', label: '1990s', from: 1990, to: 1999 },
    { id: '1980s', label: '1980s', from: 1980, to: 1989 },
    { id: 'older', label: t`Older`, from: 1900, to: 1979 },
  ];
}

export const RATINGS = ['6', '7', '8'];

export function voteOptions() {
  return [
    { value: undefined, label: t`Auto` },
    { value: '0', label: t`Any` },
    { value: '1000', label: '1K+' },
    { value: '10000', label: '10K+' },
  ];
}

/** Original languages offered, by how much TMDB holds in each. */
export function languages() {
  return [
    { code: 'en', label: t`English` },
    { code: 'ja', label: t`Japanese` },
    { code: 'ko', label: t`Korean` },
    { code: 'es', label: t`Spanish` },
    { code: 'fr', label: t`French` },
    { code: 'hi', label: t`Hindi` },
    { code: 'zh', label: t`Chinese` },
    { code: 'it', label: t`Italian` },
    { code: 'de', label: t`German` },
    { code: 'pt', label: t`Portuguese` },
    { code: 'tr', label: t`Turkish` },
    { code: 'th', label: t`Thai` },
    { code: 'sv', label: t`Swedish` },
    { code: 'da', label: t`Danish` },
    { code: 'no', label: t`Norwegian` },
    { code: 'pl', label: t`Polish` },
    { code: 'ru', label: t`Russian` },
  ];
}

export function readFilters(
  get: (name: string) => string | undefined
): DiscoverFilterState {
  const genres = (get('genres') ?? '').split(GENRE_SEPARATOR).filter(Boolean);
  return {
    genres,
    genreMode:
      get('gmode') === 'or' || get('gmode') === 'and'
        ? (get('gmode') as GenreMode)
        : genres.length > 1
          ? 'and'
          : 'single',
    years: get('years'),
    rating: RATINGS.includes(get('rating') ?? '') ? get('rating') : undefined,
    votes: get('votes'),
    lang: get('lang'),
    keywords: readNamed(get('kw')),
    keywordsAny: get('kwany') === '1',
    providers: readNamed(get('prov')),
  };
}

/** The server's parameters for these filters; unset ones are left out. */
export function toQuery(
  f: DiscoverFilterState,
  now = new Date()
): Record<string, string | undefined> {
  const decade = decades(now).find((d) => d.id === f.years);
  return {
    Genres: f.genres.length ? f.genres.join(GENRE_SEPARATOR) : undefined,
    TmdbGenreMatch:
      f.genreMode === 'or' && f.genres.length > 1 ? 'any' : undefined,
    Years: decade ? `${decade.from},${decade.to}` : undefined,
    MinCommunityRating: f.rating,
    TmdbMinVotes: f.votes,
    TmdbLanguage: f.lang,
    TmdbKeywords: f.keywords.length
      ? f.keywords.map((k) => k.id).join(',')
      : undefined,
    TmdbProviders: f.providers.length
      ? f.providers.map((p) => p.id).join(',')
      : undefined,
    TmdbWatchRegion: f.providers.length ? watchRegion() : undefined,
    TmdbKeywordMatch:
      f.keywordsAny && f.keywords.length > 1 ? 'any' : undefined,
  };
}

/** One removable pill per filter in use, in the drawer's order. */
export function activePills(
  f: DiscoverFilterState,
  now = new Date()
): { key: string; label: string; param: string; value?: string }[] {
  const pills = f.genres.map((g) => ({
    key: `genre:${g}`,
    label: g,
    param: 'genres',
    value: f.genres.filter((other) => other !== g).join(GENRE_SEPARATOR),
  }));
  for (const k of f.keywords)
    pills.push({
      key: `kw:${k.id}`,
      label: k.name,
      param: 'kw',
      value: namedParam(f.keywords.filter((other) => other.id !== k.id)) ?? '',
    });
  for (const p of f.providers)
    pills.push({
      key: `prov:${p.id}`,
      label: p.name,
      param: 'prov',
      value: namedParam(f.providers.filter((other) => other.id !== p.id)) ?? '',
    });
  const decade = decades(now).find((d) => d.id === f.years);
  if (decade)
    pills.push({
      key: 'years',
      label: decade.label,
      param: 'years',
      value: '',
    });
  if (f.rating)
    pills.push({
      key: 'rating',
      label: `★ ${f.rating}+`,
      param: 'rating',
      value: '',
    });
  const votes = voteOptions().find((v) => v.value === f.votes && v.value);
  const count = votes?.label;
  if (count)
    pills.push({
      key: 'votes',
      label: t`${count} ratings`,
      param: 'votes',
      value: '',
    });
  const lang = languages().find((l) => l.code === f.lang);
  if (lang)
    pills.push({ key: 'lang', label: lang.label, param: 'lang', value: '' });
  return pills.map((p) => ({ ...p, value: p.value || undefined }));
}
