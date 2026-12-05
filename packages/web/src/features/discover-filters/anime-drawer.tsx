import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { LuSearch, LuTag, LuX } from 'react-icons/lu';
import { Button } from '@aiostreams/ui/button';
import { Drawer } from '@aiostreams/ui/drawer';
import { NativeSelect } from '@aiostreams/ui/native-select';
import { TextInput } from '@aiostreams/ui/text-input';
import { useDebounce } from '@aiostreams/ui/hooks/debounce';
import { useAnimeGenres, useAnimeTagSearch } from '@/lib/jellyfin/queries';
import { Choice, Section } from './filters-drawer';
import { GENRE_SEPARATOR } from './filters';
import {
  animeFormats,
  animeSeasons,
  animeYears,
  type AnimeFilterState,
} from './anime-filters';

type Set = (param: string, value: string | undefined) => void;
type Update = (changes: Record<string, string | undefined>) => void;

const join = (list: string[]) =>
  list.length ? list.join(GENRE_SEPARATOR) : undefined;

/** Search-as-you-type over AniList's tags; picked ones show as chips. */
function TagPicker({ filters, set }: { filters: AnimeFilterState; set: Set }) {
  const [text, setText] = React.useState('');
  const query = useDebounce(text, 300);
  const search = useAnimeTagSearch(query, filters.adult);
  const found = (text.trim().length >= 2 ? (search.data ?? []) : []).filter(
    (tag) => !filters.tags.includes(tag.Name)
  );
  return (
    <section data-ui="filter-section" className="space-y-3">
      <h3 className="text-sm font-semibold">
        <Trans>Tags</Trans>
      </h3>
      <TextInput
        aria-label={t`Search tags`}
        placeholder={t`Search tags, e.g. time loop`}
        leftIcon={<LuSearch />}
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoComplete="off"
      />
      {found.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {found.map((tag) => (
            <Button
              key={tag.Name}
              size="sm"
              intent="gray-subtle"
              className="rounded-full"
              leftIcon={<LuTag />}
              onClick={() => {
                set('atags', join([...filters.tags, tag.Name]));
                setText('');
              }}
            >
              {tag.Name}
            </Button>
          ))}
        </div>
      )}
      {filters.tags.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {filters.tags.map((tag) => (
            <Button
              key={tag}
              size="sm"
              intent="white"
              className="rounded-full"
              leftIcon={<LuTag />}
              rightIcon={<LuX />}
              aria-label={removeLabel(tag)}
              onClick={() =>
                set('atags', join(filters.tags.filter((x) => x !== tag)))
              }
            >
              {tag}
            </Button>
          ))}
        </div>
      )}
      <p className="text-xs text-[--muted]">
        <Trans>Titles must have every tag picked, from AniList.</Trans>
      </p>
    </section>
  );
}

function removeLabel(name: string) {
  return t`Remove ${name}`;
}

/**
 * Discover's anime filters, from AniList. As with the TMDB drawer, changes
 * apply at once and the button only closes it.
 */
export function AnimeFiltersDrawer({
  open,
  onOpenChange,
  filters,
  total,
  counting,
  set,
  update,
  clear,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: AnimeFilterState;
  /** Undefined while AniList hasn't said how many there are. */
  total: number | undefined;
  counting: boolean;
  set: Set;
  update: Update;
  clear: () => void;
}) {
  const genres = useAnimeGenres(filters.adult);
  const toggleGenre = (name: string) => {
    const on = filters.genres.includes(name);
    const next =
      filters.genreMode === 'single'
        ? on
          ? []
          : [name]
        : on
          ? filters.genres.filter((g) => g !== name)
          : [...filters.genres, name];
    set('agenres', join(next));
  };
  const toggle = (param: string, current: string | undefined, value: string) =>
    set(param, current === value ? undefined : value);
  const inUse =
    filters.genres.length > 0 ||
    filters.tags.length > 0 ||
    !!(filters.season || filters.year || filters.format) ||
    filters.adult ||
    filters.hideMature;

  return (
    <Drawer
      data-ui="dialog"
      data-name="anime-filters"
      open={open}
      onOpenChange={onOpenChange}
      title={t`Anime filters`}
      side="right"
      size="md"
      overlayClass="bg-black/40"
      contentClass="flex flex-col gap-0 overflow-hidden p-0"
      headerClass="px-6 pb-3 pt-[calc(1.25rem+env(safe-area-inset-top))]"
    >
      <div className="flex-1 space-y-7 overflow-y-auto px-6 pb-6">
        {(genres.data?.length ?? 0) > 0 && (
          <Section
            label={t`Genres`}
            hint={
              filters.genreMode === 'and'
                ? t`Titles must match every genre picked.`
                : undefined
            }
          >
            {genres.data!.map((name) => (
              <Choice
                key={name}
                on={filters.genres.includes(name)}
                onClick={() => toggleGenre(name)}
              >
                {name}
              </Choice>
            ))}
            <div className="mt-1 flex w-full gap-2 border-t border-white/10 pt-3">
              <Choice
                on={filters.genreMode === 'single'}
                onClick={() =>
                  update({
                    agmode: undefined,
                    ...(filters.genres.length > 1 && {
                      agenres: filters.genres[0],
                    }),
                  })
                }
              >
                <Trans>Single</Trans>
              </Choice>
              <Choice
                on={filters.genreMode === 'and'}
                onClick={() => set('agmode', 'and')}
              >
                <Trans>And</Trans>
              </Choice>
            </div>
          </Section>
        )}

        <TagPicker filters={filters} set={set} />

        <Section label={t`Season`}>
          {animeSeasons().map((s) => (
            <Choice
              key={s.value}
              on={filters.season === s.value}
              onClick={() => toggle('season', filters.season, s.value)}
            >
              {s.label}
            </Choice>
          ))}
        </Section>

        <section data-ui="filter-section" className="space-y-3">
          <h3 className="text-sm font-semibold">
            <Trans>Year</Trans>
          </h3>
          <NativeSelect
            aria-label={t`Year`}
            value={filters.year ?? ''}
            onChange={(e) => set('ayear', e.target.value || undefined)}
            options={[
              { value: '', label: t`Any year` },
              ...animeYears().map((y) => ({ value: y, label: y })),
            ]}
          />
        </section>

        <Section label={t`Format`}>
          {animeFormats().map((f) => (
            <Choice
              key={f.value}
              on={filters.format === f.value}
              onClick={() => toggle('aformat', filters.format, f.value)}
            >
              {f.label}
            </Choice>
          ))}
        </Section>

        <Section
          label={t`Content`}
          hint={t`Adult titles are the explicit ones; mature series like Berserk show either way. Hiding mature themes leaves out ecchi and titles tagged nudity or gore.`}
        >
          <Choice
            on={filters.hideMature}
            onClick={() =>
              set('mature', filters.hideMature ? undefined : 'hide')
            }
          >
            <Trans>Hide mature themes</Trans>
          </Choice>
          <Choice
            on={filters.adult}
            onClick={() => set('adult', filters.adult ? undefined : '1')}
          >
            <Trans>Include adult titles</Trans>
          </Choice>
        </Section>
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
          {counting
            ? t`Counting…`
            : total === undefined
              ? t`Show titles`
              : plural(total, { one: 'Show # title', other: 'Show # titles' })}
        </Button>
      </div>
    </Drawer>
  );
}
