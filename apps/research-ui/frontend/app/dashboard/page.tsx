"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRequireAuth } from "@/lib/auth";
import { api, type Contribution, type Mission, type User } from "@/lib/api";
import styles from "../research-account.module.css";

export default function DashboardPage() {
  const { user, loading } = useRequireAuth();
  if (loading || !user) return <p role="status" className={styles.status}>{loading ? "Loading dashboard…" : "Opening sign in…"}</p>;
  return <ResearchDashboard key={user.id} user={user} />;
}

function ResearchDashboard({ user }: { user: User }) {
  const isParent = user.role === "parent";
  const [missions, setMissions] = useState<Mission[] | null>();
  const [contributions, setContributions] = useState<Contribution[] | null>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    api.missions.list().then(
      result => { if (current) setMissions(result); },
      () => { if (current) setMissions(null); }
    );
    const request = isParent ? api.reviews.queue() : api.contributions.list();
    request.then(
      result => { if (current) setContributions(result); },
      () => { if (current) setContributions(null); }
    );
    return () => { current = false; };
  }, [isParent, attempt]);

  function retry() {
    if (missions === null) setMissions(undefined);
    if (contributions === null) setContributions(undefined);
    setAttempt(attempt + 1);
  }

  const editable = contributions?.filter(c => c.status === "draft" || c.status === "changes_requested");
  const work = isParent ? contributions : editable;
  const workHref = isParent ? "/review" : "/contributions";
  const stats = [
    { label: "Active missions", count: missions?.length, href: "/missions" },
    ...(isParent ? [{ label: "Awaiting review", count: contributions?.length, href: "/review" }] : [
      { label: "Drafts", count: contributions?.filter(c => c.status === "draft").length, href: workHref },
      { label: "Submitted", count: contributions?.filter(c => c.status === "submitted" || c.status === "under_review").length, href: workHref },
      { label: "Approved", count: contributions?.filter(c => c.status === "approved").length, href: workHref },
      { label: "Need changes", count: contributions?.filter(c => c.status === "changes_requested").length, href: workHref },
    ]),
  ];

  return (
    <div className={styles.dashboard}>
      <header className={styles.dashboardHeader}>
        <h1>{user.display_name}’s dashboard</h1>
        <p className={styles.intro}>{isParent ? "Review camp research and manage your family’s missions." : "Pick a mission or continue a camp you’ve been researching."}</p>
        <nav className={styles.actions} aria-label="Research shortcuts">
          <Link className={styles.primaryLink} href={workHref}>{isParent ? "Review contributions" : "Continue editing"}</Link>
          <Link className={styles.secondaryLink} href="/missions">Add or update camp info</Link>
          <Link className={styles.secondaryLink} href="/camps">Browse catalog</Link>
        </nav>
      </header>

      <section aria-label="Research totals">
        <ul className={styles.stats}>
          {stats.map(stat => (
            <li key={stat.label}>
              <Link href={stat.href}>
                <span className={styles.statValue}>
                  {stat.count ?? <><span aria-hidden="true">–</span><span className="sr-only">Count unavailable</span></>}
                </span>
                <span>{stat.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <div className={styles.panels}>
        <section className={styles.panel} aria-labelledby="work-title">
          <div className={styles.panelHeader}>
            <h2 id="work-title">{isParent ? "Review queue" : "Continue editing"}</h2>
            <Link href={workHref}>{isParent ? "View queue" : "All contributions"}</Link>
          </div>
          {contributions === null ? <LoadError what={isParent ? "the review queue" : "your contributions"} retry={retry} />
            : !work ? <p className={styles.status} role="status">Loading contributions…</p>
            : work.length === 0 ? <p className={styles.status}>{isParent ? "No contributions are waiting for review." : <>No drafts to edit. <Link href="/missions">Open a mission</Link> to start one.</>}</p>
            : (
              <ul className={styles.records}>
                {work.slice(0, 3).map(c => (
                  <li key={c.id}><Link href={workHref + "/" + c.id}>
                    <strong>{c.camp_name || "Untitled camp"}</strong>
                    <span>{[isParent ? "" : c.status === "changes_requested" ? "Needs changes" : "Draft", c.city, c.region, isParent ? c.website_url : ""].filter(Boolean).join(" · ")}</span>
                  </Link></li>
                ))}
              </ul>
            )}
        </section>

        <section className={styles.panel} aria-labelledby="missions-title">
          <div className={styles.panelHeader}>
            <h2 id="missions-title">Active missions</h2>
            <Link href="/missions">All missions</Link>
          </div>
          {missions === null ? <LoadError what="missions" retry={retry} />
            : !missions ? <p className={styles.status} role="status">Loading missions…</p>
            : missions.length === 0 ? <p className={styles.status}>No active missions.{isParent && <> <Link href="/missions/new">Create a mission</Link></>}</p>
            : (
              <ul className={styles.records}>
                {missions.slice(0, 3).map(m => (
                  <li key={m.id}><Link href={"/missions/" + m.id}>
                    <strong>{m.title}</strong>
                    {m.description && <span>{m.description}</span>}
                    {(m.region || m.program_family) && <span className={styles.metadata}>{[m.region, m.program_family].filter(Boolean).join(" · ")}</span>}
                  </Link></li>
                ))}
              </ul>
            )}
        </section>
      </div>
    </div>
  );
}

function LoadError({ what, retry }: { what: string; retry: () => void }) {
  return <div className={styles.status} role="alert">
    Could not load {what}.{" "}
    <button type="button" className={styles.textButton} onClick={retry}>Try again</button>
  </div>;
}
