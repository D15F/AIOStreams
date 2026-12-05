import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { Button } from '@aiostreams/ui/button';
import { Drawer } from '@aiostreams/ui/drawer';
import { NativeSelect } from '@aiostreams/ui/native-select';
import {
  decades,
  GENRE_SEPARATOR,
  languages,
  RATINGS,
  voteOptions,
  type DiscoverFilterState,
} from './filters';

/** A pill that toggles; pressed ones read white, like the page's tabs. */
function Choice({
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

function Section({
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

/**
 * Discover's filters. Each change applies at once, so the grid and the count
 * behind the drawer follow it; the button only closes the drawer.
 */
export function FiltersDrawer({
  open,
  onOpenChange,
  genres,
  filters,
  total,
  counting,
  set,
  clear,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The current kind's genre names. */
  genres: string[];
  filters: DiscoverFilterState;
  total: number | undefined;
  counting: boolean;
  set: (param: string, value: string | undefined) => void;
  clear: () => void;
}) {
  const toggleGenre = (name: string) => {
    const next = filters.genres.includes(name)
      ? filters.genres.filter((g) => g !== name)
      : [...filters.genres, name];
    set('genres', next.length ? next.join(GENRE_SEPARATOR) : undefined);
  };
  const toggle = (param: string, current: string | undefined, value: string) =>
    set(param, current === value ? undefined : value);
  const inUse =
    filters.genres.length > 0 ||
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
            hint={t`Titles must match every genre picked.`}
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
          </Section>
        )}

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
