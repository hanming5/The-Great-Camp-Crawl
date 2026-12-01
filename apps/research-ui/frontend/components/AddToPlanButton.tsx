"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { api, type SummerPlan } from "@/lib/api";
import styles from "@/app/camp-record.module.css";

export default function AddToPlanButton({ campId, onAdded }: { campId: number; onAdded?: () => void }) {
  const [plans, setPlans] = useState<SummerPlan[] | null>(null);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const panelId = useId();
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    let current = true;
    api.plans.list().then(rows => {
      if (current) setPlans(rows);
    }).catch(err => {
      if (current) setError(err.message || "Unable to load summer plans.");
    });
    return () => { current = false; };
  }, [open]);

  async function handleAdd(plan: SummerPlan) {
    setAdding(true);
    setMessage("");
    setError("");
    try {
      await api.plans.addToShortlist(plan.id, { camp_id: campId });
      setMessage(`Added to ${plan.title}.`);
      onAdded?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to add this camp.");
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className={styles.planner} onKeyDown={e => {
      if (e.key === "Escape") { setOpen(false); trigger.current?.focus(); }
    }}>
      <button
        ref={trigger} aria-expanded={open} aria-controls={panelId}
        onClick={() => { setPlans(null); setError(""); setMessage(""); setOpen(!open); }}
        className={styles.secondaryButton}
      >
        Add to plan
      </button>
      {open && (
        <div id={panelId} className={styles.planPicker}>
          <strong>Summer plans</strong>
          {plans === null && !error && <p role="status">Loading plans…</p>}
          {plans?.length === 0 && <p>You have no summer plans yet. <Link href="/plans" className={styles.textLink}>Open plans</Link></p>}
          {plans?.map(plan => (
            <button key={plan.id} onClick={() => handleAdd(plan)} disabled={adding}>
              {plan.title} ({plan.year})
            </button>
          ))}
          {message && <p role="status">{message}</p>}
          {error && <p role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}
