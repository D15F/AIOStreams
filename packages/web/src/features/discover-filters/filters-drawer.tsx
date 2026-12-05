import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { Button } from '@aiostreams/ui/button';
import { Drawer } from '@aiostreams/ui/drawer';
import { Combobox } from '@aiostreams/ui/combobox';
import { NativeSelect } from '@aiostreams/ui/native-select';
import { TextInput } from '@aiostreams/ui/text-input';
import { useDebounce } from '@aiostreams/ui/hooks/debounce';
import { LuSearch, LuTag, LuX } from 'react-icons/lu';
import { useKeywordSearch, useWatchProviders } from '@/lib/jellyfin/queries';
import {
  decades,
  GENRE_SEPARATOR,
  namedParam,
  languages,
  RATINGS,
  voteOptions,
  watchRegion,
  type DiscoverFilterState,
  type GenreMode,
} from './filters';

/** A pill that toggles; pressed ones read white, like the page's tabs. */
export function Choice({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      data-ui="filter-choice"
      data-selected={on || undefined}
      aria-pressed={on}
      size="sm"
      intent={on ? 'white' : 'gray-subtle'}
      className="rounded-full"
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

export function Section({
  label,
  note,
  hint,
  children,
}: {
  label: string;
  note?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section data-ui="filter-section" className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold">{label}</h3>
        {note && <span className="text-xs text-[--muted]">{note}</span>}
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
      {hint && <p className="text-xs text-[--muted]">{hint}</p>}
    </section>
  );
}

/** Search-as-you-type over TMDB's keywords; picked ones show as chips. */
function KeywordPicker({
  filters,
  set,
}: {
  filters: DiscoverFilterState;
  set: (param: string, value: string | undefined) => void;
}) {
  const [text, setText] = React.useState('');
  const query = useDebounce(text, 300);
  const search = useKeywordSearch(query);
  const picked = new Set(filters.keywords.map((k) => k.id));
  const found = (text.trim().length >= 2 ? (search.data ?? []) : []).filter(
    (k) => !picked.has(k.Id)
  );
  const pick = (id: number, name: string) => {
    set('kw', namedParam([...filters.keywords, { id, name }]));
    setText('');
  };
  const remove = (id: number) =>
    set('kw', namedParam(filters.keywords.filter((k) => k.id !== id)));

  return (
    <section data-ui="filter-section" className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold">
          <Trans>Keywords</Trans>
        </h3>
        {filters.keywords.length > 1 && (
          <span className="text-xs text-[--muted]">
            {filters.keywordsAny ? t`Any match` : t`All must match`}
          </span>
        )}
      </div>
      <TextInput
        aria-label={t`Search keywords`}
        placeholder={t`Search keywords, e.g. heist`}
        leftIcon={<LuSearch />}
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoComplete="off"
      />
      {found.length > 0 && (
        <div data-ui="keyword-suggestions" className="flex flex-wrap gap-2">
          {found.map((k) => (
            <Button
              key={k.Id}
              size="sm"
              intent="gray-subtle"
              className="rounded-full"
              leftIcon={<LuTag />}
              onClick={() => pick(k.Id, k.Name)}
            >
              {k.Name}
            </Button>
          ))}
        </div>
      )}
      {filters.keywords.length > 0 && (
        <div data-ui="keyword-chips" className="flex flex-wrap gap-2">
          {filters.keywords.map((k) => (
            <Button
              key={k.id}
              size="sm"
              intent="white"
              className="rounded-full"
              leftIcon={<LuTag />}
              rightIcon={<LuX />}
              aria-label={removeKeywordLabel(k.name)}
              onClick={() => remove(k.id)}
            >
              {k.name}
            </Button>
          ))}
        </div>
      )}
      {filters.keywords.length > 1 ? (
        <div className="flex gap-2">
          <Choice
            on={!filters.keywordsAny}
            onClick={() => set('kwany', undefined)}
          >
            <Trans>Match all</Trans>
          </Choice>
          <Choice on={filters.keywordsAny} onClick={() => set('kwany', '1')}>
            <Trans>Match any</Trans>
          </Choice>
        </div>
      ) : (
        <p className="text-xs text-[--muted]">
          <Trans>
            Plot tags from TMDB, like “time loop” or “based on novel”.
          </Trans>
        </p>
      )}
    </section>
  );
}

/** The region's streaming services, as a dropdown picking one. */
function ProviderPicker({
  kind,
  filters,
  set,
}: {
  kind: string;
  filters: DiscoverFilterState;
  set: (param: string, value: string | undefined) => void;
}) {
  const region = watchRegion();
  const providers = useWatchProviders(region, kind);
  const regionName = React.useMemo(() => {
    try {
      return (
        new Intl.DisplayNames([navigator.language], { type: 'region' }).of(
          region
        ) ?? region
      );
    } catch {
      return region;
    }
  }, [region]);
  // A service picked under the other kind stays, listed after this kind's.
  const options = [
    ...(providers.data ?? []).map((p) => ({ id: p.Id, name: p.Name })),
    ...filters.providers.filter(
      (p) => !providers.data?.some((o) => o.Id === p.id)
    ),
  ];
  if (!options.length) return null;
  return (
    <section data-ui="filter-section" className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold">
          <Trans>Streaming on</Trans>
        </h3>
        <span className="text-xs text-[--muted]">{regionName}</span>
      </div>
      <Combobox
        data-ui="provider-picker"
        aria-label={t`Streaming services`}
        placeholder={t`Any service`}
        emptyMessage={t`Nothing matches.`}
        keepOpenOnSelect={false}
        options={options.map((o) => ({
          value: String(o.id),
          label: o.name,
          textValue: o.name,
        }))}
        value={filters.providers.slice(0, 1).map((p) => String(p.id))}
        onValueChange={(ids) =>
          set(
            'prov',
            namedParam(
              // One at a time: the newest pick replaces the one before.
              ids.slice(-1).flatMap((id) => {
                const o = options.find((x) => String(x.id) === id);
                return o ? [o] : [];
              })
            )
          )
        }
      />
      <p className="text-xs text-[--muted]">
        <Trans>Titles you can stream on it in your region.</Trans>
      </p>
    </section>
  );
}

function removeKeywordLabel(name: string) {
  return t`Remove ${name}`;
}

/**
 * Discover's filters. Each change applies at once, so the grid and the count
 * behind the drawer follow it; the button only closes the drawer.
 */
export function FiltersDrawer({
  open,
  onOpenChange,
  genres,
  kind,
  filters,
  total,
  counting,
  set,
  update,
  clear,
}: {
  open: boolean;
  /** The kind shown, Movie or Series, whose services are listed. */
  kind: string;
  onOpenChange: (open: boolean) => void;
  /** The current kind's genre names. */
  genres: string[];
  filters: DiscoverFilterState;
  total: number | undefined;
  counting: boolean;
  set: (param: string, value: string | undefined) => void;
  /** Several parameters in one step. */
  update: (changes: Record<string, string | undefined>) => void;
  clear: () => void;
}) {
  const toggleGenre = (name: string) => {
    const on = filters.genres.includes(name);
    // One at a time: picking a genre replaces the one before.
    const next =
      filters.genreMode === 'single'
        ? on
          ? []
          : [name]
        : on
          ? filters.genres.filter((g) => g !== name)
          : [...filters.genres, name];
    set('genres', next.length ? next.join(GENRE_SEPARATOR) : undefined);
  };
  const setGenreMode = (mode: GenreMode) =>
    update({
      gmode: mode === 'single' ? undefined : mode,
      // Back to one at a time keeps the first genre picked.
      ...(mode === 'single' &&
        filters.genres.length > 1 && { genres: filters.genres[0] }),
    });
  const toggle = (param: string, current: string | undefined, value: string) =>
    set(param, current === value ? undefined : value);
  const inUse =
    filters.genres.length > 0 ||
    filters.keywords.length > 0 ||
    filters.providers.length > 0 ||
    !!(filters.years || filters.rating || filters.votes || filters.lang);

  return (
    <Drawer
      data-ui="dialog"
      data-name="discover-filters"
      open={open}
      onOpenChange={onOpenChange}
      title={t`Filters`}
      side="right"
      size="md"
      overlayClass="bg-black/40"
      contentClass="flex flex-col gap-0 overflow-hidden p-0"
      headerClass="px-6 pb-3 pt-[calc(1.25rem+env(safe-area-inset-top))]"
    >
      <div className="flex-1 space-y-7 overflow-y-auto px-6 pb-6">
        {genres.length > 0 && (
          <Section
            label={t`Genres`}
            note={
              filters.genres.length
                ? plural(filters.genres.length, {
                    one: '# picked',
                    other: '# picked',
                  })
                : undefined
            }
            hint={
              filters.genreMode === 'or'
                ? t`Titles match any genre picked.`
                : filters.genreMode === 'and'
                  ? t`Titles must match every genre picked.`
                  : undefined
            }
          >
            {genres.map((name) => (
              <Choice
                key={name}
                on={filters.genres.includes(name)}
                onClick={() => toggleGenre(name)}
              >
                {name}
              </Choice>
            ))}
            <div
              data-ui="genre-mode"
              className="mt-1 flex w-full gap-2 border-t border-white/10 pt-3"
            >
              <Choice
                on={filters.genreMode === 'single'}
                onClick={() => setGenreMode('single')}
              >
                <Trans>Single</Trans>
              </Choice>
              <Choice
                on={filters.genreMode === 'or'}
                onClick={() => setGenreMode('or')}
              >
                <Trans>Or</Trans>
              </Choice>
              <Choice
                on={filters.genreMode === 'and'}
                onClick={() => setGenreMode('and')}
              >
                <Trans>And</Trans>
              </Choice>
            </div>
          </Section>
        )}

        <KeywordPicker filters={filters} set={set} />

        <Section label={t`Release year`}>
          {decades().map((d) => (
            <Choice
              key={d.id}
              on={filters.years === d.id}
              onClick={() => toggle('years', filters.years, d.id)}
            >
              {d.label}
            </Choice>
          ))}
        </Section>

        <Section label={t`Minimum rating`}>
          <Choice on={!filters.rating} onClick={() => set('rating', undefined)}>
            <Trans>Any</Trans>
          </Choice>
          {RATINGS.map((r) => (
            <Choice
              key={r}
              on={filters.rating === r}
              onClick={() => toggle('rating', filters.rating, r)}
            >
              ★ {r}+
            </Choice>
          ))}
        </Section>

        <Section
          label={t`Number of ratings`}
          hint={t`Auto lists titles with at least 100 ratings, so ones almost nobody has rated don’t crowd the list.`}
        >
          {voteOptions().map((v) => (
            <Choice
              key={v.label}
              on={filters.votes === v.value}
              onClick={() => set('votes', v.value)}
            >
              {v.label}
            </Choice>
          ))}
        </Section>

        <section data-ui="filter-section" className="space-y-3">
          <h3 className="text-sm font-semibold">
            <Trans>Original language</Trans>
          </h3>
          <NativeSelect
            aria-label={t`Original language`}
            value={filters.lang ?? ''}
            onChange={(e) => set('lang', e.target.value || undefined)}
            options={[
              { value: '', label: t`Any language` },
              ...languages().map((l) => ({ value: l.code, label: l.label })),
            ]}
          />
        </section>

        <ProviderPicker kind={kind} filters={filters} set={set} />
      </div>

      <div
        data-ui="filters-footer"
        className="flex items-center gap-3 border-t border-white/10 px-6 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
      >
        {inUse && (
          <Button intent="gray-basic" className="rounded-full" onClick={clear}>
            <Trans>Clear all</Trans>
          </Button>
        )}
        <Button
          intent="white"
          className="ms-auto rounded-full"
          disabled={total === 0}
          onClick={() => onOpenChange(false)}
        >
          {counting || total === undefined
            ? t`Counting…`
            : plural(total, { one: 'Show # title', other: 'Show # titles' })}
        </Button>
      </div>
    </Drawer>
  );
}
