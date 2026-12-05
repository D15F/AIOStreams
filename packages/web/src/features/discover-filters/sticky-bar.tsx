import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { LuSlidersHorizontal } from 'react-icons/lu';
import { Button } from '@aiostreams/ui/button';
import { cn } from '@aiostreams/ui/core/styling';
import { useScrollAway } from '@/components/shell/page-scroll';
import { PillTabs } from '@/components/pill-tabs';
import { currentHost } from '@/lib/hosts';

/** Whether the page has scrolled past `marker`, which sits under its header. */
function useScrolledPast(marker: React.RefObject<HTMLElement | null>) {
  const [past, setPast] = React.useState(false);
  React.useEffect(() => {
    const el = marker.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) =>
      setPast(!entry.isIntersecting && entry.boundingClientRect.top < 0)
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [marker]);
  return past;
}

/**
 * One slim row of Discover's controls for deep in the grid: it comes back as
 * the page scrolls up and goes as it scrolls down, so the drawer and the type
 * are a flick away without giving the grid up. A remote moves up through the
 * grid and Back goes to the top, so TVs go without it.
 */
export function DiscoverStickyBar<K extends string>({
  marker,
  title,
  total,
  kinds,
  kind,
  onKind,
  filterCount,
  onFilters,
}: {
  /** An element under the page's own header; the bar shows once it's gone. */
  marker: React.RefObject<HTMLElement | null>;
  title: string;
  total: number | undefined;
  kinds: { value: K; label: string }[];
  kind: K;
  onKind: (kind: K) => void;
  filterCount: number;
  onFilters: () => void;
}) {
  const tv = !!currentHost().tv;
  const bar = React.useRef<HTMLDivElement>(null);
  const [away] = useScrollAway(bar, !tv);
  const past = useScrolledPast(marker);
  const shown = !tv && past && !away;
  if (tv) return null;

  return (
    // No height of its own, so the grid doesn't move when it comes and goes.
    <div
      data-ui="discover-sticky"
      className="sticky top-[calc(0.5rem+env(safe-area-inset-top))] z-[5] h-0 lg:top-[calc(var(--top-bar-wide,0px)+0.5rem+env(safe-area-inset-top))]"
    >
      <div
        ref={bar}
        inert={!shown}
        aria-hidden={!shown}
        className={cn(
          'flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-gray-950/95 p-2 ps-4 backdrop-blur transition duration-200 ease-out',
          shown
            ? 'translate-y-0 opacity-100'
            : 'pointer-events-none -translate-y-3 opacity-0'
        )}
      >
        <span className="font-semibold">{title}</span>
        {total != null && (
          <span className="text-sm text-[--muted]">
            {plural(total, { one: '# title', other: '# titles' })}
          </span>
        )}
        {kinds.length > 1 && (
          <PillTabs
            name="kind-sticky"
            options={kinds}
            value={kind}
            onChange={onKind}
          />
        )}
        <Button
          intent="gray-subtle"
          size="sm"
          className="ms-auto rounded-full"
          leftIcon={<LuSlidersHorizontal />}
          aria-label={t`Filters`}
          onClick={onFilters}
        >
          <Trans>Filters</Trans>
          {filterCount > 0 && (
            <span className="ms-1 rounded-full bg-brand-500/30 px-1.5 text-xs font-bold text-brand-200">
              {filterCount}
            </span>
          )}
        </Button>
      </div>
    </div>
  );
}
