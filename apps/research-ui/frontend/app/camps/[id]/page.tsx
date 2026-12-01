"use client";

import { Children, useEffect, useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import { useParams } from "next/navigation";
import Link from "next/link";
import { api, Camp, CampEnrichmentPayload, CampPlanMembership } from "@/lib/api";
import FavoriteButton from "@/components/FavoriteButton";
import AddToPlanButton from "@/components/AddToPlanButton";
import { useAuth } from "@/lib/auth";
import { buildContributionPrefillQuery } from "@/lib/contribution-prefill";
import { cleanText, formatBounds, formatCampPrice, formatDuration, formatLocation, formatTags, formatVerificationDate } from "@/lib/camp-display";
import styles from "../../camp-record.module.css";

function linkStandaloneSource(children: ReactNode) {
  return Children.map(children, child => {
    if (typeof child !== "string") return child;
    const url = child.trim();
    return /^https?:\/\/[^\s<>]+$/i.test(url) ? <a href={url}>{url}</a> : child;
  });
}

/** Replace literal control characters inside JSON string values with their escape sequences. */
function sanitizeJsonString(text: string): string {
  let inString = false;
  let escaped = false;
  let result = "";
  for (const char of text) {
    if (escaped) {
      result += char;
      escaped = false;
      continue;
    }
    if (char === "\\" && inString) {
      result += char;
      escaped = true;
      continue;
    }
    if (char === '"') {
      inString = !inString;
      result += char;
      continue;
    }
    if (inString) {
      if (char === "\n") { result += "\\n"; continue; }
      if (char === "\r") { result += "\\r"; continue; }
      if (char === "\t") { result += "\\t"; continue; }
    }
    result += char;
  }
  return result;
}

export default function CampDetailPage() {
  const { id } = useParams<{ id: string }>();
  return <CampRecord key={id} recordId={id} />;
}

function CampRecord({ recordId }: { recordId: string }) {
  const { user, loading: authLoading } = useAuth();

  const [camp, setCamp] = useState<Camp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [moderationReason, setModerationReason] = useState("not_a_camp");
  const [moderationNotes, setModerationNotes] = useState("");
  const [moderating, setModerating] = useState(false);
  const [actionError, setActionError] = useState("");

  const [showClipboard, setShowClipboard] = useState(false);
  const [clipboardLabel, setClipboardLabel] = useState("");
  const [clipboardText, setClipboardText] = useState("");
  const [showPaste, setShowPaste] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [importResult, setImportResult] = useState("");
  const [campPlans, setCampPlans] = useState<CampPlanMembership[]>([]);
  const [planRevision, setPlanRevision] = useState(0);

  useEffect(() => {
    let current = true;
    api.camps.get(recordId).then(result => {
      if (current) setCamp(result);
    }).catch(err => {
      if (current) setError(err.message || "We could not load this camp.");
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [recordId]);

  useEffect(() => {
    if (!user) return;
    let current = true;
    api.camps.plans(recordId).then(result => {
      if (current) setCampPlans(result);
    }).catch(() => {});
    return () => { current = false; };
  }, [recordId, user, planRevision]);

  if (loading) return <p className={styles.message} role="status">Loading camp details…</p>;
  if (error || !camp) return (
    <div className={styles.emptyState}>
      <h1 className={styles.title}>Camp unavailable</h1>
      <p role="alert">{error || "This record could not be found."}</p>
      <Link href="/camps" className={styles.button}>Browse the catalog</Link>
    </div>
  );

  const tags = [...new Set([...formatTags(camp.program_family), ...formatTags(camp.camp_types)])];
  const contributionQuery = buildContributionPrefillQuery({
    recordId: camp.record_id,
    campName: camp.display_name || camp.name,
    websiteUrl: camp.website_url || undefined,
    country: camp.country || undefined,
    region: camp.region || undefined,
    city: camp.city || undefined,
    venueName: camp.venue_name || undefined,
  });
  const contributionHref = contributionQuery ? `/missions?${contributionQuery}` : "/missions";

  async function handleModeration(isExcluded: boolean, reason = moderationReason) {
    setModerating(true);
    setActionError("");
    try {
      const updated = await api.camps.moderate(recordId, {
        is_excluded: isExcluded,
        reason: isExcluded ? reason : undefined,
        notes: isExcluded ? moderationNotes : undefined,
      });
      setCamp(updated);
      if (!isExcluded) {
        setModerationNotes("");
      }
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : "Failed to update camp moderation");
    } finally {
      setModerating(false);
    }
  }

  function buildCampPrompt(c: Camp): string {
    const missing: string[] = [];
    if (!cleanText(c.city)) missing.push("city where the program is physically located (city)");
    if (!cleanText(c.region)) missing.push("state/province/region code, e.g. TX or BC (region)");
    if (c.ages_min == null && c.ages_max == null) missing.push("age range (ages_min, ages_max)");
    if (c.grades_min == null && c.grades_max == null) missing.push("grade range (grades_min, grades_max)");
    if (c.duration_min_days == null && c.duration_max_days == null) missing.push("session duration in days (duration_min_days, duration_max_days)");
    if (c.pricing_min == null && c.pricing_max == null) missing.push("pricing range in the published currency (pricing_min, pricing_max, pricing_currency)");
    if (c.contact_email == null) missing.push("contact email (contact_email)");
    if (c.contact_phone == null) missing.push("contact phone (contact_phone)");
    if (c.operator_name == null) missing.push("organization/operator name (operator_name)");
    if (c.overnight_confirmed == null) missing.push("whether this is an overnight/residential program (overnight_confirmed: true/false)");
    if (c.active_confirmed == null) missing.push("whether dated evidence shows activity within the last 24 months (active_confirmed: true/false)");
    if (c.boarding_included == null) missing.push("whether boarding/housing is included in the price (boarding_included: true/false)");
    if (c.description_md == null || c.description_md.trim().length < 100) missing.push("a detailed description of the program in markdown (description_md)");

    const lines: string[] = [
      `I'm researching this youth program for my child. Please visit the website and fill in the missing details.`,
      "",
      `**Program:** ${c.display_name || c.name}`,
      `**Location:** ${formatLocation(c) ?? "Unknown"}`,
    ];
    if (c.website_url) lines.push(`**Website:** ${c.website_url}`);
    if (c.operator_name) lines.push(`**Operator:** ${c.operator_name}`);

    lines.push("");
    if (missing.length > 0) {
      lines.push("**Missing information I need filled in:**");
      missing.forEach(m => lines.push(`- ${m}`));
    } else {
      lines.push("All key fields are filled. Please verify the existing data and add anything else notable.");
    }

    lines.push(
      "",
      "Use the original published currency. Omit unknown fields. Cite dated official sources as Markdown links in description_md. Return only a JSON object using these field names:",
      "```json",
      "{",
      '  "ages_min": 10,',
      '  "ages_max": 17,',
      '  "grades_min": 5,',
      '  "grades_max": 12,',
      '  "duration_min_days": 7,',
      '  "duration_max_days": 14,',
      '  "pricing_currency": "USD",',
      '  "pricing_min": 1500,',
      '  "pricing_max": 3000,',
      '  "boarding_included": true,',
      '  "overnight_confirmed": true,',
      '  "active_confirmed": true,',
      '  "contact_email": "info@example.com",',
      '  "contact_phone": "555-123-4567",',
      '  "operator_name": "Organization Name",',
      '  "city": "Austin",',
      '  "region": "TX",',
      '  "description_md": "A 2-3 paragraph markdown description of the program..."',
      "}",
      "```",
    );

    return lines.join("\n");
  }

  function buildDeepResearchPrompt(c: Camp): string {
    const lines: string[] = [
      `I'm a parent researching residential/overnight youth programs for my child. Please do a **thorough deep-dive** on the program below — browse every relevant page (home, about, programs, admissions, FAQ, housing, cost, staff, alumni, contact) and compile everything a parent would want to know before applying. The goal is a reference document so complete that I never need to visit the site myself.`,
      "",
      `**Program:** ${c.display_name || c.name}`,
      `**Location:** ${formatLocation(c) ?? "Unknown"}`,
    ];
    if (c.website_url) lines.push(`**Website:** ${c.website_url}`);
    if (c.operator_name) lines.push(`**Operator:** ${c.operator_name}`);

    lines.push(
      "",
      "---",
      "",
      "## What to research and include",
      "",
      "**Program basics**",
      "- Full official name, operator/host organization, and physical address of venue",
      "- Is this genuinely overnight/residential, or day-only? (confirm clearly)",
      "- What dated evidence shows activity within the last 24 months? Which upcoming session, if any, is accepting applications?",
      "- Age range, grade range, and any eligibility prerequisites",
      "",
      "**Session structure**",
      "- All available session lengths (e.g. 1-week, 2-week, full summer)",
      "- Specific session dates or date windows for the upcoming year",
      "- Typical daily schedule — wake-up through lights-out",
      "- How many participants per session; cohort size",
      "",
      "**Curriculum & activities**",
      "- What participants actually do each day: classes, projects, field work, performances, competitions, labs, etc.",
      "- Instructors: credentials, whether they are professors, industry professionals, or counselors",
      "- Academic rigor level — casual enrichment vs. rigorous coursework vs. somewhere in between",
      "- Any certifications, portfolios, or tangible outputs participants leave with",
      "",
      "**Admissions & selectivity**",
      "- Is it selective (application + review) or open enrollment (pay and attend)?",
      "- If selective: acceptance rate if known, what they look for, required essays/portfolio/test scores",
      "- Application open and deadline dates",
      "- Notification timeline",
      "",
      "**Cost & financial aid**",
      "- Full tuition/program fee (break down if multiple sessions or tiers)",
      "- What is included: housing, meals, materials, activities, transportation from airport, etc.",
      "- What is NOT included and typical additional costs",
      "- Scholarships, fellowships, or need-based aid available — amounts, how to apply, deadlines",
      "- Refund/cancellation policy",
      "",
      "**Housing & facilities**",
      "- Type of housing: dorms, cabins, host families, campus residence halls",
      "- Room assignments: shared or private; co-ed or separated",
      "- Meals: dining hall, dietary accommodations, quality notes if mentioned",
      "- Campus or venue description — setting (urban campus, lakeside, forest, etc.)",
      "- Key facilities: labs, studios, stages, pools, athletic fields, maker spaces",
      "",
      "**Social environment & culture**",
      "- Typical camper/participant background and where they come from (national, international, regional)",
      "- Friendships, community feel — is it competitive, collaborative, or mixed?",
      "- Evening and weekend activities, free time, social events",
      "- Technology policy: phones allowed, restricted, or confiscated?",
      "",
      "**Health, safety & supervision**",
      "- Counselor-to-participant ratio",
      "- Medical staff or clinic on-site",
      "- Any notable safety policies or accreditations (ACA accreditation, university affiliation, etc.)",
      "",
      "**Staff & leadership**",
      "- Who directs or founded the program and their background",
      "- Counselor/TA profile: undergrads, grad students, working professionals?",
      "",
      "**Outcomes & reputation**",
      "- Notable alumni outcomes, college placements, awards, or published work if known",
      "- Press mentions, rankings, or third-party endorsements",
      "- Any red flags, controversies, or common criticisms found online",
      "",
      "**Logistics for families**",
      "- Nearest major airport and whether shuttle/transport is provided",
      "- What to bring / packing list highlights",
      "- Visitation policy during session",
      "- Contact: main phone, email, admissions contact name if available",
      "",
      "---",
      "",
      "## Output format",
      "",
      "Respond with **ONLY** a valid JSON object — no prose before or after it.",
      "The `description_md` field must use rich Markdown with `##` section headers matching the topics above.",
      "Cite dated official sources as Markdown links. Include only facts supported by those sources.",
      "Use bullet lists, bold labels, and tables where they help readability.",
      "If you cannot find a piece of information, write `*Not found on site.*` under that section rather than skipping it.",
      "",
      "```json",
      "{",
      '  "overnight_confirmed": true,',
      '  "active_confirmed": true,',
      '  "description_md": "## Overview\\n\\n[3-4 sentence intro]\\n\\n## Session Structure\\n\\n..."',
      "}",
      "```",
    );
    return lines.join("\n");
  }

  async function copyResearchPrompt(deep: boolean) {
    if (!camp) return;
    const text = deep ? buildDeepResearchPrompt(camp) : buildCampPrompt(camp);
    const name = deep ? "Deep research prompt" : "Missing details prompt";
    setClipboardText(text);
    setShowClipboard(true);
    try {
      await navigator.clipboard.writeText(text);
      setClipboardLabel(name + " copied");
    } catch {
      setClipboardLabel(name + ". Select the text below to copy it.");
    }
  }

  async function updateResearchStatus(field: "confidence" | "draft_status", value: string) {
    setActionError("");
    try {
      setCamp(await api.camps.enrich(recordId, { [field]: value }));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Unable to save the change.");
    }
  }

  async function handleImportEnrichment() {
    setImportResult("");
    try {
      // Strip markdown code fences if present
      let text = pasteText.trim();
      if (text.startsWith("```")) {
        text = text.replace(/^```(?:json)?\s*\n?/, "").replace(/\n?```\s*$/, "");
      }
      // Extract the first complete JSON object, discarding any trailing content
      // (e.g. ChatGPT sometimes appends markdown footnote links after the JSON block)
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (jsonMatch) text = jsonMatch[0];
      // Fix unescaped control characters inside JSON string values (common in pasted ChatGPT output)
      text = sanitizeJsonString(text);
      const parsed = JSON.parse(text) as CampEnrichmentPayload;
      const updated = await api.camps.enrich(recordId, parsed);
      setCamp(updated);
      setImportResult("Enrichment applied successfully!");
      setPasteText("");
      setShowPaste(false);
    } catch (e) {
      setImportResult(`Error: ${e instanceof Error ? e.message : "Invalid JSON"}`);
    }
  }

  const verified = formatVerificationDate(camp.last_verified);
  const statusValues = ["candidate", "draft", "published", "archived"];
  if (camp.draft_status && !statusValues.includes(camp.draft_status)) statusValues.push(camp.draft_status);
  const facts = [
    ["Ages", formatBounds(camp.ages_min, camp.ages_max)],
    ["Grades", formatBounds(camp.grades_min, camp.grades_max)],
    ["Session length", formatDuration(camp)],
    ["Program cost", formatCampPrice(camp)],
  ];
  const researchStatus = camp.is_excluded ? "Hidden from catalog" :
    camp.overnight_confirmed ? "Overnight confirmed" : "Overnight unverified";

  return (
    <div className={styles.page}>
      <Link href="/camps" className={styles.backLink}>Camp catalog</Link>
      <header className={styles.recordHeader}>
        <span className={camp.overnight_confirmed && !camp.is_excluded ? styles.confirmed : styles.pending}>{researchStatus}</span>
        <h1 className={styles.title}>{camp.display_name || camp.name}</h1>
        <p className={styles.subtitle}>{formatLocation(camp) || "Location unlisted"}</p>
        <div className={styles.headerActions}>
          {camp.website_url && <a href={camp.website_url} className={styles.button}>Visit website</a>}
          {user && <>
            <AddToPlanButton campId={camp.id} onAdded={() => setPlanRevision(n => n + 1)} />
            <FavoriteButton campId={camp.id} />
          </>}
        </div>
      </header>

      <dl className={styles.factGrid} aria-label="Program at a glance">
        {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className={!value ? styles.unknown : undefined}>{value ?? "Not listed"}</dd></div>)}
      </dl>

      <div className={styles.bodyGrid}>
        <section className={styles.panel}>
          <h2>Program details</h2>
          <dl className={styles.detailList}>
            <div><dt>Venue</dt><dd>{cleanText(camp.venue_name) || "Not listed"}</dd></div>
            <div><dt>Operator</dt><dd>{cleanText(camp.operator_name) || "Not listed"}</dd></div>
            <div><dt>Boarding in price</dt><dd>{camp.boarding_included == null ? "Not listed" : camp.boarding_included ? "Included" : "Not included"}</dd></div>
            {!!tags.length && <div><dt>Program types</dt><dd>{tags.join(" · ")}</dd></div>}
          </dl>
        </section>

        <aside className={styles.column} aria-label="Record information">
          <section className={styles.panel}>
            <h2>Verification</h2>
            <dl className={styles.detailList}>
              <div><dt>Recent activity</dt><dd>{camp.active_confirmed == null ? "Not listed" : camp.active_confirmed ? "Confirmed" : "Unconfirmed"}</dd></div>
              <div><dt>Last verified</dt><dd>{verified || "No date recorded"}</dd></div>
              {camp.confidence && <div><dt>Confidence</dt><dd className="capitalize">{camp.confidence}</dd></div>}
              {camp.draft_status && <div><dt>Record status</dt><dd className="capitalize">{camp.draft_status.replace(/_/g, " ")}</dd></div>}
            </dl>
          </section>
          {(cleanText(camp.contact_email) || cleanText(camp.contact_phone)) && (
            <section className={styles.panel}>
              <h2>Contact</h2>
              <div className={styles.contactList}>
                {cleanText(camp.contact_email) && <a href={`mailto:${camp.contact_email}`} className={styles.textLink}>{camp.contact_email}</a>}
                {cleanText(camp.contact_phone) && <a href={`tel:${camp.contact_phone}`} className={styles.textLink}>{camp.contact_phone}</a>}
              </div>
            </section>
          )}
          {user && campPlans.length > 0 && (
            <section className={styles.panel}>
              <h2>Your summer plans</h2>
              <ul className={styles.planList}>
                {campPlans.map(plan => <li key={plan.shortlist_item_id}>
                  <Link href={`/plans/${plan.plan_id}`} className={styles.textLink}>{plan.plan_title} ({plan.plan_year})</Link>
                  <span className="capitalize">{plan.status}</span>
                </li>)}
              </ul>
            </section>
          )}
          <section className={styles.panel}>
            <h2>Suggest a correction</h2>
            <p>Submit a source or updated program detail for review.</p>
            {authLoading ? <p role="status">Checking sign-in…</p> : (
              <div className={styles.linkList}>
                <Link href={user ? contributionHref : "/login"} className={styles.textLink}>{user ? "Add information through a mission" : "Sign in to contribute"}</Link>
                <Link href={user ? "/contributions" : "/register"} className={styles.textLink}>{user ? "View contributions" : "Create an account"}</Link>
              </div>
            )}
          </section>
        </aside>
        {camp.description_md?.trim() && (
          <section className={styles.panel}>
            <h2>Research notes</h2>
            <div className={`prose prose-sm max-w-none ${styles.markdown}`}>
              <ReactMarkdown components={{
                h1: ({ children }) => <h3>{children}</h3>,
                h2: ({ children }) => <h3>{children}</h3>,
                h3: ({ children }) => <h4>{children}</h4>,
                li: ({ children }) => <li>{linkStandaloneSource(children)}</li>,
                p: ({ children }) => <p>{linkStandaloneSource(children)}</p>,
              }}>{camp.description_md.replace(/ *:contentReference\[oaicite:\d+\]\{index=\d+\}/g, "")}</ReactMarkdown>
            </div>
          </section>
        )}
      </div>

      {user && (
        <details className={styles.tools}>
          <summary>Research and review tools</summary>
          <div className={styles.toolContent}>
            <section>
              <h2>Research clipboard</h2>
              <p>Copy a research prompt, check its sources, then paste the JSON response to update this record.</p>
              <div className={styles.actions}>
                <button onClick={() => copyResearchPrompt(false)} className={styles.secondaryButton}>Copy missing details prompt</button>
                <button onClick={() => copyResearchPrompt(true)} className={styles.secondaryButton}>Copy deep research prompt</button>
                <button aria-expanded={showPaste} onClick={() => setShowPaste(!showPaste)} className={styles.secondaryButton}>{showPaste ? "Close import" : "Paste results"}</button>
              </div>
              {showClipboard && <div className={styles.clipboard}>
                <p role="status">{clipboardLabel}</p>
                <pre>{clipboardText}</pre>
                <button onClick={() => setShowClipboard(false)} className={styles.textLink}>Close prompt</button>
              </div>}
              {showPaste && <div className={styles.clipboard}>
                <label htmlFor="enrichment-json">Research response (JSON)</label>
                <textarea id="enrichment-json" value={pasteText} onChange={e => setPasteText(e.target.value)} rows={8} />
                <button onClick={handleImportEnrichment} disabled={!pasteText.trim()} className={styles.button}>Apply research</button>
              </div>}
              {importResult && <p role="status">{importResult}</p>}
            </section>
            {user.role === "parent" && <section>
              <h2>Research status</h2>
              <div className={styles.formGrid}>
                <label>Confidence
                  <select value={camp.confidence ?? ""} onChange={e => updateResearchStatus("confidence", e.target.value)}>
                    <option value="" disabled>Not listed</option>
                    {["low", "medium", "high"].map(value => <option key={value}>{value}</option>)}
                  </select>
                </label>
                <label>Record status
                  <select value={camp.draft_status ?? ""} onChange={e => updateResearchStatus("draft_status", e.target.value)}>
                    <option value="" disabled>Not listed</option>
                    {statusValues.map(value => <option key={value} value={value}>{value.replace(/_/g, " ")}</option>)}
                  </select>
                </label>
              </div>
            </section>}
            <section>
              <h2>{camp.is_excluded ? "Hidden from public catalog" : "Flag this record"}</h2>
              {camp.is_excluded ? <>
                {camp.exclusion_reason && <p>{camp.exclusion_reason.replace(/_/g, " ")}</p>}
                {camp.exclusion_notes && <p>{camp.exclusion_notes}</p>}
                {user.role === "parent" && <button onClick={() => handleModeration(false)} disabled={moderating} className={styles.secondaryButton}>Restore to catalog</button>}
              </> : <>
                <p>Flagging a record hides it from the public catalog.</p>
                {user.role === "parent" ? <>
                  <div className={styles.formGrid}>
                    <label>Reason
                      <select value={moderationReason} onChange={e => setModerationReason(e.target.value)}>
                        <option value="not_a_camp">Not a camp</option>
                        <option value="not_overnight">Day-only program</option>
                        <option value="duplicate_or_wrong_venue">Duplicate or wrong venue</option>
                        <option value="inactive_or_out_of_scope">Inactive or out of scope</option>
                        <option value="other">Other</option>
                      </select>
                    </label>
                    <label>Review notes
                      <textarea value={moderationNotes} onChange={e => setModerationNotes(e.target.value)} rows={2} />
                    </label>
                  </div>
                  <button onClick={() => handleModeration(true)} disabled={moderating} className={styles.secondaryButton}>Hide from catalog</button>
                </> : <div className={styles.actions}>
                  <button onClick={() => handleModeration(true, "not_a_camp")} disabled={moderating} className={styles.secondaryButton}>Flag as non-camp</button>
                  <button onClick={() => handleModeration(true, "duplicate_or_wrong_venue")} disabled={moderating} className={styles.secondaryButton}>Flag duplicate or wrong venue</button>
                </div>}
              </>}
            </section>
            {actionError && <p role="alert">{actionError}</p>}
          </div>
        </details>
      )}
    </div>
  );
}
