"use client";

import { Suspense, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { api, type Favorite } from "@/lib/api";
import { cleanText, formatBounds, formatCampPrice, formatDuration, formatLocation, formatTags, formatVerificationDate } from "@/lib/camp-display";
import styles from "../camp-record.module.css";

type ComparedCamp = Favorite["camp"] & { notes: string | null };

type ComparisonField = {
  label: string;
  read: (camp: ComparedCamp) => string | null;
  render?: (camp: ComparedCamp, value: string) => ReactNode;
};

function confirmation(confirmed: boolean | null) {
  if (confirmed === null) return null;
  return confirmed ? "Confirmed" : "Unconfirmed";
}

const fields: ComparisonField[] = [
  { label: "Location", read: formatLocation },
  { label: "Ages", read: c => formatBounds(c.ages_min, c.ages_max) },
  { label: "Grades", read: c => formatBounds(c.grades_min, c.grades_max) },
  { label: "Session length", read: formatDuration },
  { label: "Program cost", read: formatCampPrice },
  { label: "Boarding in price", read: c => c.boarding_included == null ? null : c.boarding_included ? "Included" : "Not included" },
  { label: "Overnight stay", read: c => confirmation(c.overnight_confirmed) },
  { label: "Recent activity", read: c => confirmation(c.active_confirmed) },
  { label: "Program family", read: c => formatTags(c.program_family).join(", ") || null },
  { label: "Camp types", read: c => formatTags(c.camp_types).join(", ") || null },
  { label: "Venue", read: c => cleanText(c.venue_name) },
  { label: "Operator", read: c => cleanText(c.operator_name) },
  { label: "Website", read: c => cleanText(c.website_url), render: (camp, value) => (
    <a href={value} className={styles.textLink} aria-label={`Website for ${camp.display_name || camp.name}`}>Visit website</a>
  ) },
  { label: "Email", read: c => cleanText(c.contact_email), render: (_, value) => <a className={styles.textLink} href={`mailto:${value}`}>{value}</a> },
  { label: "Phone", read: c => cleanText(c.contact_phone), render: (_, value) => <a className={styles.textLink} href={`tel:${value}`}>{value}</a> },
  { label: "Research confidence", read: c => cleanText(c.confidence) },
  { label: "Last verified", read: c => formatVerificationDate(c.last_verified) },
  { label: "Your notes", read: c => c.notes?.trim() || null },
];

function CompareContent() {
  const { user, loading } = useAuth();
  const params = useSearchParams();
  if (loading) return <p role="status" className={styles.message}>Loading comparison…</p>;
  if (!user) return (
    <div className={styles.emptyState}>
      <h1 className={styles.title}>Compare camps</h1>
      <p>Sign in to compare the camps in your favorites.</p>
      <Link href="/login" className={styles.button}>Sign in</Link>
    </div>
  );
  return <Comparison key={user.id} selection={params.get("ids")} />;
}

function Comparison({ selection }: { selection: string | null }) {
  const [favorites, setFavorites] = useState<Favorite[] | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [differencesOnly, setDifferencesOnly] = useState(false);

  useEffect(() => {
    let active = true;
    api.favorites.list().then(result => {
      if (active) setFavorites(result);
    }).catch(err => {
      if (active) setError(err.message || "We could not load your favorites.");
    });
    return () => { active = false; };
  }, [attempt]);

  if (error) return (
    <div className={styles.emptyState}>
      <h1 className={styles.title}>Compare camps</h1>
      <p role="alert">{error}</p>
      <button className={styles.button} onClick={() => { setError(""); setAttempt(i => i + 1); }}>Try again</button>
    </div>
  );
  if (!favorites) return <p role="status" className={styles.message}>Loading your favorites…</p>;
  const ids = selection?.split(",").map(Number);
  const camps = favorites.filter(f => !ids || ids.includes(f.camp_id)).map(f => ({ ...f.camp, notes: f.notes }));

  if (camps.length < 2) return (
    <div className={styles.emptyState}>
      <h1 className={styles.title}>Compare camps</h1>
      <p>Choose at least two camps in your favorites to see their details side by side.</p>
      <Link href="/favorites" className={styles.button}>Choose favorites</Link>
    </div>
  );

  const rows = fields.filter(field => !differencesOnly || new Set(camps.map(field.read)).size > 1);

  return (
    <div className={styles.page}>
      <Link href="/favorites" className={styles.backLink}>Favorites</Link>
      <header className={styles.compareHeader}>
        <div>
          <h1 className={styles.title}>Compare camps</h1>
          <p className={styles.subtitle}>{camps.length} programs from your favorites</p>
        </div>
        <label className={styles.toggle}>
          <input type="checkbox" checked={differencesOnly} onChange={e => setDifferencesOnly(e.target.checked)} />
          Show differences only
        </label>
      </header>
      <p className={styles.scrollHint}>Scroll across to see the other camps.</p>
      <div role="region" aria-label="Camp comparison, scroll horizontally to see more programs" tabIndex={0} className={styles.tableFrame}>
        <table className={styles.table}>
          <caption className="sr-only">Selected camp details, one column per program</caption>
          <thead>
            <tr>
              <th scope="col">Program</th>
              {camps.map(c => (
                <th scope="col" key={c.id}>
                  <Link href={`/camps/${encodeURIComponent(c.record_id)}`}>{c.display_name || c.name}</Link>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(field => (
              <tr key={field.label}>
                <th scope="row">{field.label}</th>
                {camps.map(camp => {
                  const value = field.read(camp);
                  return <td key={camp.id}>{value ? (field.render ? field.render(camp, value) : value) : <span className={styles.unknown}>Not listed</span>}</td>;
                })}
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={camps.length + 1}>All listed details match.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function ComparePage() {
  return <Suspense fallback={<p role="status" className={styles.message}>Loading comparison…</p>}><CompareContent /></Suspense>;
}
