"use client";

/**
 * /availability: filter, sort and paginate the 128 residences in the browser.
 *
 * The inventory is a static array, so everything runs client-side with useMemo. That makes the
 * page identical on the static export (Cloudflare Pages) and on Node. The active filter and page
 * live in the query string (same keys as the in-experience panel, lib/availability.ts), so a
 * filtered view can be shared and bookmarked; back/forward restore it.
 * The server-rendered HTML is the default view (all residences, page 1), which is what search
 * engines and visitors without JavaScript get.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { INVENTORY_SUMMARY, type Unit } from "@/data/units";
import { PRICES_PUBLISHED } from "@/data/pricing";
import {
  ASPECT_OPTIONS,
  BED_OPTIONS,
  DEFAULT_FILTER,
  PRICE_BOUNDS,
  PRICE_FILTER_ENABLED,
  SORT_OPTIONS,
  STATUS_OPTIONS,
  type UnitFilter,
  filterToQuery,
  filterUnits,
  isFilterDefault,
  parseFilter,
  unitLabel,
} from "@/lib/availability";
import { formatBaths, formatEUR, formatInt, formatPrice } from "@/lib/format";

const PAGE_SIZE = 24;

const STATUS_TEXT = { available: "Available", reserved: "Reserved", sold: "Sold" } as const;
const STATUS_DOT = { available: "bg-available", reserved: "bg-reserved", sold: "bg-sold" } as const;

const priceSteps = (() => {
  const out: number[] = [];
  for (let v = PRICE_BOUNDS.min; v <= PRICE_BOUNDS.max; v += 250_000) out.push(v);
  if (out[out.length - 1] !== PRICE_BOUNDS.max) out.push(PRICE_BOUNDS.max);
  return out;
})();

interface ViewState {
  filter: UnitFilter;
  page: number;
}

const DEFAULT_STATE: ViewState = { filter: DEFAULT_FILTER, page: 1 };

/** Query string → view state (junk falls back to defaults, as in parseFilter). */
function readQuery(search: string): ViewState {
  const q = new URLSearchParams(search);
  const params: Record<string, string | string[]> = {};
  for (const key of new Set(q.keys())) {
    const values = q.getAll(key);
    params[key] = values.length > 1 ? values : (values[0] ?? "");
  }
  // `status` is multi-valued: always hand parseFilter the full list.
  if (q.has("status")) params.status = q.getAll("status");
  const page = Number(q.get("page"));
  return { filter: parseFilter(params), page: Number.isInteger(page) && page > 1 ? page : 1 };
}

function toQuery({ filter, page }: ViewState): string {
  const q = new URLSearchParams(filterToQuery(filter));
  if (page > 1) q.set("page", String(page));
  return q.toString();
}

export function AvailabilityView() {
  const [state, setState] = useState<ViewState>(DEFAULT_STATE);
  const [ready, setReady] = useState(false);
  const { filter } = state;

  // Adopt the URL on load and on back/forward.
  useEffect(() => {
    const sync = () => setState(readQuery(window.location.search));
    sync();
    setReady(true);
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  // Mirror state into the URL (replace, not push: each tweak isn't a history entry).
  useEffect(() => {
    if (!ready) return;
    const query = toQuery(state);
    const next = `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`;
    if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) window.history.replaceState(null, "", next);
  }, [state, ready]);

  const results = useMemo(() => filterUnits(filter), [filter]);
  const pageCount = Math.max(1, Math.ceil(results.length / PAGE_SIZE));
  const page = Math.min(state.page, pageCount);
  const pageRows = useMemo(() => results.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), [results, page]);

  /** Any filter change goes back to page 1. */
  const update = useCallback((patch: Partial<UnitFilter>) => setState((s) => ({ filter: { ...s.filter, ...patch }, page: 1 })), []);
  const goTo = (p: number) => {
    setState((s) => ({ ...s, page: p }));
    document.getElementById("results")?.scrollIntoView({ block: "start" });
  };
  const toggleStatus = (s: (typeof STATUS_OPTIONS)[number], on: boolean) =>
    update({ status: STATUS_OPTIONS.filter((x) => (x === s ? on : filter.status.includes(x))) });

  const filterQuery = filterToQuery(filter);
  const pageHref = (p: number) => {
    const q = toQuery({ filter, page: p });
    return `/availability${q ? `?${q}` : ""}`;
  };

  const from = results.length === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, results.length);

  return (
    <>
      <header className="mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-6">
        <div>
          <a href="/" className="font-display text-2xl font-light tracking-[0.3em] text-bone">
            SOLSTICE
          </a>
          <p className="label mt-1 text-mist">Residences</p>
          <h1 className="mt-8 font-display text-5xl font-light leading-none sm:text-6xl">Availability</h1>
          <p className="mt-4 max-w-xl text-[15px] font-light leading-relaxed text-bone/70">
            {INVENTORY_SUMMARY.total} residences over 32 floors. {INVENTORY_SUMMARY.available} available, {INVENTORY_SUMMARY.reserved} reserved,{" "}
            {INVENTORY_SUMMARY.sold} sold. {PRICES_PUBLISHED ? `Prices from ${formatEUR(INVENTORY_SUMMARY.fromPriceEUR)}.` : "Prices on request."}
          </p>
        </div>
        <a href={`/${filterQuery ? `?${filterQuery}` : ""}`} className="label border border-brass/60 px-5 py-3 text-brass">
          Open the 3D experience
        </a>
      </header>

      {/* Filters apply as you change them; the GET action is only a no-JavaScript fallback. */}
      <form
        method="get"
        action="/availability"
        onSubmit={(e) => e.preventDefault()}
        className="mx-auto mt-10 grid max-w-6xl gap-5 border-y border-bone/10 py-6 sm:grid-cols-2 lg:grid-cols-[repeat(5,auto)_1fr] lg:items-end"
      >
        <input type="hidden" name="f" value="1" />
        <Field label="Bedrooms" htmlFor="beds">
          <select id="beds" name="beds" value={filter.beds ?? ""} onChange={(e) => update({ beds: e.target.value ? Number(e.target.value) : null })} className={selectCls}>
            <option value="">Any</option>
            {BED_OPTIONS.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Aspect" htmlFor="aspect">
          <select
            id="aspect"
            name="aspect"
            value={filter.aspect ?? ""}
            onChange={(e) => update({ aspect: e.target.value === "ocean" || e.target.value === "bay" ? e.target.value : null })}
            className={selectCls}
          >
            <option value="">Any</option>
            {ASPECT_OPTIONS.map((a) => (
              <option key={a} value={a}>
                {a === "ocean" ? "Ocean" : "Bay"}
              </option>
            ))}
          </select>
        </Field>
        {PRICE_FILTER_ENABLED && (
          <>
            <Field label="Min price" htmlFor="min">
              <select
                id="min"
                name="min"
                value={filter.minPrice}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  update(v > filter.maxPrice ? { minPrice: filter.maxPrice, maxPrice: v } : { minPrice: v });
                }}
                className={selectCls}
              >
                {priceSteps.map((v) => (
                  <option key={v} value={v}>
                    {formatEUR(v)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Max price" htmlFor="max">
              <select
                id="max"
                name="max"
                value={filter.maxPrice}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  update(v < filter.minPrice ? { minPrice: v, maxPrice: filter.minPrice } : { maxPrice: v });
                }}
                className={selectCls}
              >
                {priceSteps.map((v) => (
                  <option key={v} value={v}>
                    {formatEUR(v)}
                  </option>
                ))}
              </select>
            </Field>
          </>
        )}
        <Field label="Sort" htmlFor="sort">
          <select id="sort" name="sort" value={filter.sort} onChange={(e) => update({ sort: e.target.value as UnitFilter["sort"] })} className={selectCls}>
            {SORT_OPTIONS.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
        <fieldset className="flex flex-wrap items-center gap-4 lg:justify-end">
          <legend className="label mb-2 text-mist lg:sr-only">Status</legend>
          {STATUS_OPTIONS.map((s) => (
            <label key={s} className="label flex items-center gap-2 text-bone/80">
              <input
                type="checkbox"
                name="status"
                value={s}
                checked={filter.status.includes(s)}
                onChange={(e) => toggleStatus(s, e.target.checked)}
                className="accent-brass"
              />
              {STATUS_TEXT[s]}
            </label>
          ))}
          {!isFilterDefault(filter) && (
            <button type="button" onClick={() => setState(DEFAULT_STATE)} className="label text-mist underline underline-offset-4">
              Reset
            </button>
          )}
        </fieldset>
      </form>

      <div id="results" className="mx-auto mt-8 max-w-6xl scroll-mt-6 overflow-x-auto">
        <table className="w-full min-w-180 border-collapse text-left">
          <caption className="label pb-4 text-left text-mist" aria-live="polite">
            {results.length === 0
              ? `0 of ${INVENTORY_SUMMARY.total} residences`
              : pageCount > 1
                ? `${from}–${to} of ${results.length} matching · ${INVENTORY_SUMMARY.total} residences`
                : `${results.length} of ${INVENTORY_SUMMARY.total} residences`}
          </caption>
          <thead>
            <tr className="border-b border-bone/15">
              {["Residence", "Level", "Bedrooms", "Baths", "Interior", "Aspect", "Price", "Status", ""].map((h) => (
                <th key={h || "action"} scope="col" className="label py-3 pr-4 font-normal text-mist">
                  {h || <span className="sr-only">Action</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((u) => (
              <Row key={u.id} u={u} />
            ))}
          </tbody>
        </table>
        {results.length === 0 && (
          <p className="py-16 text-center font-display text-2xl italic text-bone/70">
            No residences match these filters.{" "}
            <button type="button" onClick={() => setState(DEFAULT_STATE)} className="text-brass not-italic">
              Reset
            </button>
          </p>
        )}
      </div>

      {pageCount > 1 && (
        <nav aria-label="Results pages" className="mx-auto mt-8 flex max-w-6xl flex-wrap items-center gap-2">
          <PageLink href={pageHref(page - 1)} disabled={page === 1} onGo={() => goTo(page - 1)} label="Previous page">
            ← Prev
          </PageLink>
          {Array.from({ length: pageCount }, (_, i) => i + 1).map((p) => (
            <PageLink key={p} href={pageHref(p)} current={p === page} onGo={() => goTo(p)} label={`Page ${p}`}>
              {p}
            </PageLink>
          ))}
          <PageLink href={pageHref(page + 1)} disabled={page === pageCount} onGo={() => goTo(page + 1)} label="Next page">
            Next →
          </PageLink>
        </nav>
      )}
    </>
  );
}

function Row({ u }: { u: Unit }) {
  const sold = u.status === "sold";
  return (
    <tr id={u.id} aria-disabled={sold || undefined} className={`border-b border-bone/5 ${sold ? "opacity-40" : ""}`}>
      <th scope="row" className="py-4 pr-4 font-display text-2xl font-light">
        {u.floor}
        <span className="italic text-brass">{u.line}</span>
      </th>
      <td className="py-4 pr-4 text-[14px] font-light">{u.floor}</td>
      <td className="py-4 pr-4 text-[14px] font-light">{u.beds}</td>
      <td className="py-4 pr-4 text-[14px] font-light">{formatBaths(u.baths)}</td>
      <td className="py-4 pr-4 text-[14px] font-light tabular-nums">{formatInt(u.sf)} sf</td>
      <td className="py-4 pr-4 text-[14px] font-light">{u.aspect === "ocean" ? "Ocean" : "Bay"}</td>
      <td className="py-4 pr-4 font-display text-lg font-light tabular-nums">{sold ? "—" : formatPrice(u.priceEUR)}</td>
      <td className="py-4 pr-4">
        <span className="label flex items-center gap-2 text-bone/80">
          <span aria-hidden className={`inline-block h-1.5 w-1.5 rounded-full ${STATUS_DOT[u.status]}`} />
          {STATUS_TEXT[u.status]}
        </span>
      </td>
      <td className="py-4 text-right whitespace-nowrap">
        {sold ? (
          <span className="label text-mist">Unavailable</span>
        ) : (
          <span className="inline-flex gap-5">
            <a href={`/?unit=${u.id}`} className="label text-brass underline-offset-4 hover:underline" aria-label={`View ${unitLabel(u)} in 3D`}>
              View in 3D →
            </a>
            <a
              href={`/residences?residence=${u.id}#book`}
              className="label text-bone/70 underline-offset-4 hover:underline"
              aria-label={`Book a viewing of ${unitLabel(u)}`}
            >
              Book
            </a>
          </span>
        )}
      </td>
    </tr>
  );
}

function PageLink({
  href,
  current,
  disabled,
  onGo,
  label,
  children,
}: {
  href: string;
  current?: boolean;
  disabled?: boolean;
  onGo: () => void;
  label: string;
  children: React.ReactNode;
}) {
  const cls = "label min-w-10 border px-3 py-2 text-center";
  if (disabled) {
    return (
      <span aria-disabled className={`${cls} border-bone/10 text-bone/30`}>
        {children}
      </span>
    );
  }
  return (
    <a
      href={href}
      aria-label={label}
      aria-current={current ? "page" : undefined}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        onGo();
      }}
      className={`${cls} ${current ? "border-brass bg-brass/10 text-brass" : "border-bone/15 text-bone/80"}`}
    >
      {children}
    </a>
  );
}

const selectCls = "w-full border border-bone/15 bg-ink px-3 py-2.5 text-[14px] text-bone";

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={htmlFor} className="label text-mist">
        {label}
      </label>
      {children}
    </div>
  );
}
