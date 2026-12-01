import type { Camp } from "./api";

export function cleanText(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text && !/^(unknown|unkn?|n\/?a|tbd|null|none|unspecified)$/i.test(text) ? text : null;
}

const countries: Record<string, string> = { US: "United States", CA: "Canada", MX: "Mexico" };

export function formatLocation(camp: Camp): string | null {
  const country = cleanText(camp.country);
  const parts = [cleanText(camp.city), cleanText(camp.region), country && (countries[country.toUpperCase()] ?? country)];
  return parts.filter(Boolean).join(", ") || null;
}

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export function formatBounds(min: number | null, max: number | null): string | null {
  if (min != null && max != null) return min === max ? number.format(min) : `${number.format(min)}–${number.format(max)}`;
  if (min != null) return `From ${number.format(min)}`;
  if (max != null) return `Up to ${number.format(max)}`;
  return null;
}

export function formatDuration(camp: Camp): string | null {
  const { duration_min_days: min, duration_max_days: max } = camp;
  const bounds = formatBounds(min, max);
  if (!bounds) return null;
  return `${bounds} ${(max ?? min) === 1 ? "day" : "days"}`;
}

export function formatCampPrice(camp: Camp): string | null {
  const bounds = formatBounds(camp.pricing_min, camp.pricing_max);
  if (!bounds) return null;
  const currency = cleanText(camp.pricing_currency)?.toUpperCase();
  return currency ? `${bounds} ${currency}` : `${bounds} (currency unlisted)`;
}

export function formatTags(value: string | null): string[] {
  if (!value) return [];
  try {
    const tags: unknown = JSON.parse(value);
    if (!Array.isArray(tags)) return [];
    return [...new Set(tags.filter((tag): tag is string => typeof tag === "string" && !!cleanText(tag))
      .map(tag => tag.trim().replace(/[-_]+/g, " ").replace(/\b(stem|steam|ymca|esl|ai)\b/gi, word => word.toUpperCase())
        .replace(/^./, letter => letter.toUpperCase())))];
  } catch {
    return [];
  }
}

export function formatVerificationDate(value: string | null): string | null {
  const date = cleanText(value);
  if (!date || !/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(date)) return date;
  const parsed = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? date : parsed.toLocaleDateString("en-US", {
    month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
  });
}
