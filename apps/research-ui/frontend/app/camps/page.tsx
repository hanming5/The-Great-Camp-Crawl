"use client";

import { Suspense, useCallback, useEffect, useRef, useState, startTransition, type FormEvent } from "react";
import Link from "next/link";
import regionNames from "@/lib/regions.json";
import { cleanText, formatBounds, formatCampPrice, formatDuration, formatLocation, formatTags } from "@/lib/camp-display";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth";
import {
  api,
  ApiError,
  Camp,
  CampListResponse,
  CampStats,
  ShortlistItem,
  ShortlistStatus,
  SummerPlan,
} from "@/lib/api";

const PAGE_SIZE = 25;
const regionsByCode: Record<string, Record<string, string>> = regionNames;

function regionLabel(code: string, country: string) {
  if (country) return regionsByCode[country]?.[code] ?? code;
  const names = Object.values(regionsByCode).flatMap(regions => regions[code] ? [regions[code]] : []);
  return names.length ? names.join(" / ") : code;
}

const COUNTRY_LABELS: Record<string, string> = {
  US: "United States",
  CA: "Canada",
  MX: "Mexico",
};

const PRICE_LIMITS = [500, 1000, 2500, 5000, 10000];
const CURRENCIES = ["USD", "CAD", "MXN"];

const FACET_LABEL_OVERRIDES: Record<string, string> = {
  "4 h": "4-H",
  ai: "AI",
  esl: "ESL",
  steam: "STEAM",
  stem: "STEM",
  ymca: "YMCA",
  "pre college": "Pre-College",
  precollege: "Pre-College",
  "college precollege": "Pre-College",
  "college pre college": "Pre-College",
  "faith based camps and retreats": "Faith-Based Camps and Retreats",
  "research program": "Research Program",
  "residential academic": "Residential Academic",
  "traditional overnight camps": "Traditional Overnight Camps",
};

const SHORTLIST_STATUS_LABELS: Record<ShortlistStatus, string> = {
  interested: "Interested",
  researching: "Researching",
  applied: "Applied",
  going: "Going",
  passed: "Passed",
};

const SHORTLIST_STATUS_COLORS: Record<ShortlistStatus, string> = {
  interested: "bg-amber-50 text-amber-700 ring-amber-200",
  researching: "bg-sky-50 text-sky-700 ring-sky-200",
  applied: "bg-violet-50 text-violet-700 ring-violet-200",
  going: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  passed: "bg-slate-100 text-slate-600 ring-slate-200",
};

const EMPTY_SHORTLIST_MAP = new Map<number, ShortlistItem>();

function parsePositiveInt(value: string | null): number | null {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function normalizeFacetValue(value: string): string {
  return value.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
}

function humanizeFacet(value: string): string {
  const normalized = normalizeFacetValue(value);
  const override = FACET_LABEL_OVERRIDES[normalized];
  if (override) return override;

  return normalized
    .split(" ")
    .map((word) => {
      if (!word) return word;
      if (word.length <= 3 && /[0-9]/.test(word)) return word.toUpperCase();
      if (["and", "of", "for"].includes(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(" ");
}

function formatCountry(code: string | null | undefined): string | null {
  if (!code) return null;
  return COUNTRY_LABELS[code] ?? code;
}

function formatCount(value: number | null | undefined): string {
  if (value == null) return "—";
  return new Intl.NumberFormat("en-US").format(value);
}

function buildPlanTargetLabel(plan: SummerPlan | null): string | null {
  if (!plan) return null;
  const parts: string[] = [];
  if (plan.target_age != null) parts.push(`Age ${plan.target_age}`);
  if (plan.target_grade != null) parts.push(`Grade ${plan.target_grade}`);
  return parts.length > 0 ? parts.join(" · ") : null;
}

export default function CampCatalogPage() {
  return (
    <Suspense fallback={<div className="py-16 text-center text-sm text-slate-500">Loading camp catalog…</div>}>
      <CampCatalogInner />
    </Suspense>
  );
}

function CampCatalogInner() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user, loading: authLoading } = useAuth();
  const resultsRef = useRef<HTMLHeadingElement>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  // undefined while loading, null if facets could not be fetched.
  const [stats, setStats] = useState<CampStats | null>();
  const searchInputRef = useRef<HTMLInputElement>(null);

  const addToPlanId = searchParams.get("addToPlan");
  const requestedPlanId = addToPlanId ? Number(addToPlanId) : null;
  const planIdIsValid = requestedPlanId != null && Number.isFinite(requestedPlanId) && requestedPlanId > 0;
  const page = parsePositiveInt(searchParams.get("page")) ?? 1;
  const search = searchParams.get("q") ?? "";
  const country = (searchParams.get("country") ?? "").toUpperCase();
  const region = (searchParams.get("region") ?? "").toUpperCase();
  const requestedFamily = searchParams.get("program_family") ?? "";
  const familyKey = normalizeFacetValue(requestedFamily).replace(/ /g, "-");
  const hasFamilyCounts = stats?.program_family_counts != null;
  const programFamily = hasFamilyCounts ? (stats?.program_family_aliases?.[familyKey] ?? familyKey) : requestedFamily;
  // Older servers search the serialized JSON with LIKE. Include the string delimiters to match whole tags.
  const familyQuery = !programFamily ? undefined : hasFamilyCounts ? programFamily : JSON.stringify(programFamily);
  const requestedPriceMax = parsePositiveInt(searchParams.get("price_max"));
  const supportsBudget = stats?.supports_price_currency === true;
  const priceMax = supportsBudget ? requestedPriceMax : null;
  const waitingForStats = stats === undefined && Boolean(requestedFamily || requestedPriceMax);
  const selectedCurrency = searchParams.get("currency");
  const currency = CURRENCIES.includes(selectedCurrency ?? "") ? selectedCurrency! : country === "CA" ? "CAD" : country === "MX" ? "MXN" : "USD";
  const budgetLabel = requestedPriceMax == null ? "" : `Up to ${formatCount(requestedPriceMax)} ${currency}`;
  const overnightOnly = searchParams.get("overnight") === "1";
  const ageMatchEnabled = searchParams.get("age_match") !== "0";

  const [data, setData] = useState<CampListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadedPlanState, setLoadedPlanState] = useState<{
    planId: number | null;
    plan: SummerPlan | null;
    error: string;
  }>({
    planId: null,
    plan: null,
    error: "",
  });
  const [shortlistState, setShortlistState] = useState<{
    planId: number | null;
    items: Map<number, ShortlistItem>;
  }>({
    planId: null,
    items: EMPTY_SHORTLIST_MAP,
  });

  const planContext =
    user && planIdIsValid && loadedPlanState.planId === requestedPlanId ? loadedPlanState.plan : null;
  const planState: "idle" | "loading" | "ready" | "sign_in_required" | "error" =
    !addToPlanId
      ? "idle"
      : authLoading
        ? "loading"
        : !user
          ? "sign_in_required"
          : !planIdIsValid
            ? "error"
            : loadedPlanState.planId !== requestedPlanId
              ? "loading"
              : loadedPlanState.plan
                ? "ready"
                : loadedPlanState.error
                  ? "error"
                  : "loading";
  const planError =
    !addToPlanId
      ? ""
      : !planIdIsValid
        ? "Plan link is invalid."
        : loadedPlanState.planId === requestedPlanId
          ? loadedPlanState.error
          : "";
  const shortlistMap =
    planContext && shortlistState.planId === planContext.id ? shortlistState.items : EMPTY_SHORTLIST_MAP;

  const updateQuery = useCallback((updates: Record<string, string | null>) => {
    const params = new URLSearchParams(searchParams.toString());

    for (const [key, value] of Object.entries(updates)) {
      if (!value) {
        params.delete(key);
      } else {
        params.set(key, value);
      }
    }

    if (params.get("page") === "1") {
      params.delete("page");
    }

    const nextQuery = params.toString();
    const nextUrl = nextQuery ? `${pathname}?${nextQuery}` : pathname;

    startTransition(() => {
      router.replace(nextUrl, { scroll: false });
    });
  }, [pathname, router, searchParams]);

  const refreshShortlist = useCallback(async (planId: number) => {
    const items = await api.plans.shortlist(planId);
    const nextMap = new Map<number, ShortlistItem>();
    for (const item of items) {
      if (item.camp_id != null) nextMap.set(item.camp_id, item);
    }
    return nextMap;
  }, []);

  useEffect(() => {
    if (!planIdIsValid || authLoading || !user || requestedPlanId == null) return;

    let cancelled = false;

    api.plans
      .get(requestedPlanId)
      .then((plan) => {
        if (cancelled) return;
        setLoadedPlanState({
          planId: requestedPlanId,
          plan,
          error: "",
        });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLoadedPlanState({
          planId: requestedPlanId,
          plan: null,
          error:
            error instanceof ApiError && error.status === 401
              ? "Sign in to open this plan."
              : error instanceof Error
                ? error.message
                : "Unable to load that plan.",
        });
      });

    return () => {
      cancelled = true;
    };
  }, [authLoading, planIdIsValid, requestedPlanId, user]);

  useEffect(() => {
    if (!planContext) return;

    let cancelled = false;

    refreshShortlist(planContext.id)
      .then((items) => {
        if (cancelled) return;
        setShortlistState({
          planId: planContext.id,
          items,
        });
      })
      .catch(() => {
        if (cancelled) return;
        setShortlistState({
          planId: planContext.id,
          items: new Map(),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [planContext, refreshShortlist]);

  useEffect(() => {
    let cancelled = false;

    async function loadCamps() {
      setLoading(true);
      if (waitingForStats) return;
      try {
        const applyPlanMatch =
          Boolean(planContext) &&
          ageMatchEnabled &&
          (planContext?.target_age != null || planContext?.target_grade != null);

        const result = await api.camps.list({
          page,
          page_size: PAGE_SIZE,
          q: search || undefined,
          country: country || undefined,
          region: region || undefined,
          program_family: familyQuery,
          price_max: priceMax ?? undefined,
          price_currency: priceMax ? currency : undefined,
          overnight: overnightOnly ? true : undefined,
          ages_min: applyPlanMatch && planContext?.target_age != null ? planContext.target_age : undefined,
          ages_max: applyPlanMatch && planContext?.target_age != null ? planContext.target_age : undefined,
          grades_min: applyPlanMatch && planContext?.target_grade != null ? planContext.target_grade : undefined,
          grades_max: applyPlanMatch && planContext?.target_grade != null ? planContext.target_grade : undefined,
        });

        if (!cancelled) {
          setData(result);
        }
      } catch (error) {
        if (!cancelled) {
          console.error("Failed to load camps", error);
          setData(null);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadCamps();

    return () => {
      cancelled = true;
    };
  }, [ageMatchEnabled, country, currency, familyQuery, overnightOnly, page, planContext, priceMax, region, retryCount, search, waitingForStats]);

  useEffect(() => {
    api.camps.stats().then(setStats).catch(() => setStats(null));
  }, []);

  useEffect(() => {
    if (!data || loading) return;

    const totalPages = Math.max(1, Math.ceil(Math.max(data.total, 1) / PAGE_SIZE));
    if (page > totalPages) {
      updateQuery({ page: totalPages > 1 ? String(totalPages) : null });
    }
  }, [data, loading, page, updateQuery]);

  async function handleAddToPlan(campId: number) {
    if (!planContext) return;
    try {
      await api.plans.addToShortlist(planContext.id, { camp_id: campId });
    } catch {
      // Ignore duplicate insert races and refresh the source of truth.
    }
    const items = await refreshShortlist(planContext.id);
    setShortlistState({
      planId: planContext.id,
      items,
    });
  }

  async function handlePassCamp(itemId: number) {
    if (!planContext) return;
    await api.plans.updateItem(itemId, { status: "passed" });
    const items = await refreshShortlist(planContext.id);
    setShortlistState({
      planId: planContext.id,
      items,
    });
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const nextSearch = String(formData.get("q") ?? "").trim();
    updateQuery({
      q: nextSearch || null,
      page: null,
    });
  }

  function clearAllFilters() {
    if (searchInputRef.current) {
      searchInputRef.current.value = "";
    }
    updateQuery({
      q: null,
      country: null,
      region: null,
      program_family: null,
      price_max: null,
      currency: null,
      overnight: null,
      age_match: null,
      page: null,
    });
  }

  const totalPages = data ? Math.max(1, Math.ceil(Math.max(data.total, 1) / PAGE_SIZE)) : 0;
  const resultStart = data && data.items.length > 0 ? (page - 1) * PAGE_SIZE + 1 : 0;
  const resultEnd = data && data.items.length > 0 ? resultStart + data.items.length - 1 : 0;

  const planTargetLabel = buildPlanTargetLabel(planContext);
  const planFilterActive =
    Boolean(planContext) &&
    ageMatchEnabled &&
    (planContext?.target_age != null || planContext?.target_grade != null);

  const countryEntries = Object.entries(COUNTRY_LABELS);
  const countryRegions = stats?.regions_by_country;
  const usingGlobalRegions = Boolean(country && stats && !countryRegions);
  const regionSource = (country && countryRegions ? countryRegions[country] : stats?.by_region) ?? {};

  const regionEntries = Object.entries(regionSource)
    .filter(([code]) => !usingGlobalRegions || !regionsByCode[country] || code in regionsByCode[country])
    .sort(([a], [b]) => regionLabel(a, country).localeCompare(regionLabel(b, country)));

  const allFamilyEntries = stats
    ? Object.entries(stats.program_family_counts ?? stats.by_program_family)
        .filter(([value, count]) => count > 0 && normalizeFacetValue(value) !== "unknown")
        .sort((a, b) => b[1] - a[1] || humanizeFacet(a[0]).localeCompare(humanizeFacet(b[0])))
    : [];
  const legacyLabelCounts = new Map<string, number>();
  if (!hasFamilyCounts) {
    for (const [value] of allFamilyEntries) {
      const label = humanizeFacet(value);
      legacyLabelCounts.set(label, (legacyLabelCounts.get(label) ?? 0) + 1);
    }
  }
  function familyLabel(value: string) {
    const label = humanizeFacet(value);
    return (legacyLabelCounts.get(label) ?? 0) > 1 ? `${label} (${value})` : label;
  }

  const activeFilters: Array<{ label: string; clear: Record<string, string | null> }> = [];
  if (search) {
    activeFilters.push({
      label: `Search: ${search}`,
      clear: { q: null, page: null },
    });
  }
  if (country) {
    activeFilters.push({
      label: formatCountry(country) ?? country,
      clear: { country: null, region: null, page: null },
    });
  }
  if (region) {
    activeFilters.push({
      label: regionLabel(region, country),
      clear: { region: null, page: null },
    });
  }
  if (programFamily) {
    activeFilters.push({
      label: familyLabel(programFamily),
      clear: { program_family: null, page: null },
    });
  }
  if (priceMax) {
    activeFilters.push({
      label: budgetLabel,
      clear: { price_max: null, currency: null, page: null },
    });
  }
  if (overnightOnly) {
    activeFilters.push({
      label: "Overnight confirmed",
      clear: { overnight: null, page: null },
    });
  }

  return (
    <div className="catalog-page">
      <header className="catalog-heading">
        <h1>Camp catalog</h1>
        <p>Find a program by location or interest. Use the overnight filter to see records with confirmed stays.</p>
      </header>

      {addToPlanId && planState === "ready" && planContext && (
        <section className="rounded-[24px] border border-sky-200 bg-sky-50/80 px-5 py-4 shadow-sm">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-sky-700">Planning mode</p>
              <h2 className="text-lg font-semibold text-slate-950">{planContext.title}</h2>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
                <span>{formatCount(data?.total ?? null)} matches in this view</span>
                <span className="hidden text-slate-300 sm:inline">•</span>
                <span>{formatCount(shortlistMap.size)} already on the plan</span>
                {planTargetLabel && (
                  <>
                    <span className="hidden text-slate-300 sm:inline">•</span>
                    <span>{planTargetLabel}</span>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {planTargetLabel && (
                <label className="inline-flex items-center gap-2 rounded-full border border-sky-200 bg-white px-3 py-2 text-sm font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={ageMatchEnabled}
                    onChange={(event) => updateQuery({ age_match: event.target.checked ? null : "0", page: null })}
                    className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                  />
                  Match plan age/grade
                </label>
              )}
              <Link
                href={`/plans/${planContext.id}`}
                className="inline-flex items-center rounded-full border border-sky-200 px-3 py-2 text-sm font-medium text-sky-700 transition-colors hover:bg-sky-100"
              >
                Back to plan
              </Link>
            </div>
          </div>
        </section>
      )}

      {addToPlanId && planState === "sign_in_required" && !authLoading && (
        <section className="rounded-[24px] border border-amber-200 bg-amber-50 px-5 py-4 shadow-sm">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900">Plan shortcuts require a signed-in account.</p>
              <p className="text-sm text-slate-600">
                You can keep browsing the public catalog here, but adding camps directly to a plan needs authentication.
              </p>
            </div>
            <Link
              href="/login"
              className="inline-flex items-center rounded-full bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800"
            >
              Sign in
            </Link>
          </div>
        </section>
      )}

      {addToPlanId && planState === "error" && (
        <section className="rounded-[24px] border border-rose-200 bg-rose-50 px-5 py-4 shadow-sm">
          <p className="text-sm font-semibold text-rose-700">Plan tools are unavailable right now.</p>
          <p className="mt-1 text-sm text-slate-600">{planError || "Unable to load that plan."}</p>
        </section>
      )}

      <div className="catalog-layout">
        <aside className="filter-panel" aria-label="Catalog filters">
          <h2 className="filter-heading">Filters</h2>
          <button className="filter-toggle" onClick={() => setShowFilters(!showFilters)} aria-expanded={showFilters} aria-controls="catalog-filters">
            {showFilters ? "Hide filters" : "Show filters"}{activeFilters.length ? ` (${activeFilters.length})` : ""}
          </button>
          <div id="catalog-filters" className={`filter-fields ${showFilters ? "is-open" : ""}`}>
            <label>Country
              <select value={country} onChange={e => updateQuery({ country: e.target.value || null, region: null, page: null, currency: requestedPriceMax ? currency : null })}>
                <option value="">All countries</option>
                {country && !COUNTRY_LABELS[country] && <option value={country}>{country}</option>}
                {countryEntries.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
              </select>
            </label>
            <label>State or province
              <select value={region} onChange={e => updateQuery({ region: e.target.value || null, page: null })}>
                <option value="">All regions</option>
                {region && !regionEntries.some(([value]) => value === region) && <option value={region}>{regionLabel(region, country)}</option>}
                {regionEntries.map(([value, count]) => <option key={value} value={value}>{regionLabel(value, country)}{usingGlobalRegions ? "" : ` (${count})`}</option>)}
              </select>
            </label>
            <label>Program type
              <select value={programFamily} onChange={e => updateQuery({ program_family: e.target.value || null, page: null })}>
                <option value="">All program types</option>
                {programFamily && !allFamilyEntries.some(([v]) => v === programFamily) && <option value={programFamily}>{humanizeFacet(programFamily)}</option>}
                {allFamilyEntries.map(([v, count]) => <option key={v} value={v}>{familyLabel(v)}{hasFamilyCounts ? ` (${formatCount(count)})` : ""}</option>)}
              </select>
            </label>
            {supportsBudget && <label>Maximum listed cost
              <select value={priceMax ? `${currency}:${priceMax}` : ""} onChange={e => {
                const [unit, limit] = e.target.value.split(":");
                updateQuery({ currency: unit || null, price_max: limit || null, page: null });
              }}>
                <option value="">Any cost</option>
                {priceMax && !PRICE_LIMITS.includes(priceMax) && <option value={`${currency}:${priceMax}`}>{budgetLabel}</option>}
                {CURRENCIES.map(unit => <optgroup key={unit} label={unit}>{PRICE_LIMITS.map(limit => <option key={limit} value={`${unit}:${limit}`}>{formatCount(limit)} {unit}</option>)}</optgroup>)}
              </select>
            </label>}
            <label className="filter-checkbox"><input type="checkbox" checked={overnightOnly} onChange={e => updateQuery({ overnight: e.target.checked ? "1" : null, page: null })} />Confirmed overnight only</label>
          </div>
        </aside>
        <section className="catalog-results" aria-label="Catalog search and results">
          <form onSubmit={handleSearchSubmit} className="guide-search catalog-search" role="search">
            <label className="sr-only" htmlFor="catalog-query">Search by camp name, city, or operator</label>
            <input id="catalog-query" key={search} ref={searchInputRef} name="q" type="search" defaultValue={search} placeholder="Name, city, or operator" />
            <button type="submit">Search</button>
          </form>
          {requestedPriceMax && !supportsBudget && stats !== undefined && <p className="catalog-note" role="status">
            Your saved limit of {formatCount(requestedPriceMax)} {currency} could not be applied. Currency filtering is unavailable. {" "}
            <button className="underline" onClick={() => updateQuery({ price_max: null, currency: null, page: null })}>Clear saved limit</button>
          </p>}
          {activeFilters.length > 0 && <div className="active-filters">
            {activeFilters.map(f => <button key={Object.keys(f.clear)[0]} aria-label={`Remove ${f.label} filter`} onClick={() => updateQuery(f.clear)}>{f.label} <span aria-hidden="true">×</span></button>)}
            <button className="reset" onClick={clearAllFilters}>Clear all</button>
          </div>}
          <div className="result-heading">
            <h2 ref={resultsRef} tabIndex={-1} aria-live="polite">{loading ? "Searching…" : data ? `${formatCount(data.total)} ${data.total === 1 ? "record" : "records"}` : "Results unavailable"}</h2>
            {!loading && data && data.total > 0 && <span>{resultStart}–{resultEnd} of {formatCount(data.total)}</span>}
          </div>
          {planFilterActive && <p className="catalog-note">Showing records compatible with {planTargetLabel}, including records with unlisted eligibility.</p>}
          {loading ? <div className="catalog-state" aria-busy="true">Loading catalog records…</div>
            : !data ? <div className="catalog-state" role="alert">
              <p>The catalog could not be loaded. Your search and filters are saved in the URL.</p>
              <button className="catalog-primary" onClick={() => setRetryCount(v => v + 1)}>Try again</button>
            </div>
            : data.items.length === 0 ? <div className="catalog-state"><h3>No matching records</h3>
              <p>{activeFilters.length ? "Try a different search or remove a filter." : "There are no public records for this view yet."}</p>
              {activeFilters.length > 0 && <button className="catalog-primary" onClick={clearAllFilters}>Clear filters</button>}
            </div> : <>
            <div className="catalog-list">
              {data.items.map(camp => <CampRow key={camp.id} camp={camp}
                shortlistItem={shortlistMap.get(camp.id)} canManagePlan={Boolean(planContext && planState === "ready")}
                onAdd={() => handleAddToPlan(camp.id)} onPass={() => { const item = shortlistMap.get(camp.id); if (item) void handlePassCamp(item.id); }} />)}
            </div>
            {totalPages > 1 && <nav className="catalog-pagination" aria-label="Result pages">
              <button disabled={page <= 1} onClick={() => { updateQuery({ page: String(page - 1) }); resultsRef.current?.focus(); }}>Previous</button>
              <span>Page {page} of {formatCount(totalPages)}</span>
              <button disabled={page >= totalPages} onClick={() => { updateQuery({ page: String(page + 1) }); resultsRef.current?.focus(); }}>Next</button>
            </nav>}
          </>}
        </section>
      </div>
    </div>
  );
}

function CampRow({
  camp,
  shortlistItem,
  canManagePlan,
  onAdd,
  onPass,
}: {
  camp: Camp;
  shortlistItem?: ShortlistItem;
  canManagePlan: boolean;
  onAdd: () => void;
  onPass: () => void;
}) {
  const title = cleanText(camp.display_name) || camp.name;
  const href = `/camps/${encodeURIComponent(camp.record_id)}`;
  const facts = [
    ["Ages", formatBounds(camp.ages_min, camp.ages_max)],
    ["Grades", formatBounds(camp.grades_min, camp.grades_max)],
    ["Duration", formatDuration(camp)],
    ["Listed cost", formatCampPrice(camp)],
  ].filter(([, value]) => value);
  const operator = cleanText(camp.operator_name);
  const types = [...new Set([...formatTags(camp.program_family), ...formatTags(camp.camp_types)].map(humanizeFacet))]
    .filter(tag => !["Overnight", "Residential", "Overnight Residential", "Residential Overnight"].includes(tag)).slice(0, 4);

  return (
    <article className="camp-record">
      <div className="camp-record-header">
        <div>
          <h3><Link href={href}>{title}</Link></h3>
          <p>{formatLocation(camp) || "Location unlisted"}{operator && operator.toLowerCase() !== title.toLowerCase() && ` · ${operator}`}</p>
        </div>
        <span className={`record-status ${camp.overnight_confirmed ? "confirmed" : ""}`}>{camp.overnight_confirmed ? "Overnight confirmed" : "Overnight unconfirmed"}</span>
      </div>
      {facts.length > 0 && <dl className="record-facts">
        {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>}
      <div className="record-bottom">
        {types.length > 0 && <p className="record-types">{types.join(" · ")}</p>}
        <div className="record-actions">
          {canManagePlan &&
            (shortlistItem ? (
              <div className="flex flex-col items-stretch gap-2 lg:items-end">
                <span
                  className={`inline-flex items-center justify-center rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${SHORTLIST_STATUS_COLORS[shortlistItem.status]}`}
                >
                  {SHORTLIST_STATUS_LABELS[shortlistItem.status]}
                </span>
                {shortlistItem.status !== "passed" && (
                  <button
                    type="button"
                    onClick={onPass}
                    className="text-sm font-medium text-slate-500 transition hover:text-slate-900"
                  >
                    Mark as passed
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={onAdd}
                className="inline-flex items-center justify-center catalog-primary"
              >
                Add to plan
              </button>
            ))}
        </div>
      </div>
    </article>
  );
}
