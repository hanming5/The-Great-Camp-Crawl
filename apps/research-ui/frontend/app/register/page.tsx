"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, type RegisterOptions, type Role } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import styles from "../research-account.module.css";

export default function RegisterPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [role, setRole] = useState<Role>("child");
  const [options, setOptions] = useState<RegisterOptions | null>();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let current = true;
    api.auth.registerOptions().then(
      value => { if (current) setOptions(value); },
      () => { if (current) setOptions(null); }
    );
    return () => { current = false; };
  }, [attempt]);

  const childAllowed = options?.child_self_signup_enabled !== false;
  const parentAllowed = options?.parent_self_signup_enabled !== false;
  const selectedRole = role === "child" && !childAllowed && parentAllowed ? "parent"
    : role === "parent" && !parentAllowed && childAllowed ? "child" : role;
  const needsInvite = selectedRole === "parent" && options?.parent_invite_required;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const fields = new FormData(event.currentTarget);
    setError("");
    setSubmitting(true);
    try {
      const token = await api.auth.register(
        String(fields.get("username")), String(fields.get("display_name")),
        String(fields.get("password")), selectedRole, String(fields.get("parent_invite_code") ?? "")
      );
      login(token.access_token, token.user);
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create your account. Please try again.");
      setSubmitting(false);
    }
  }

  return (
    <section className={styles.authCard} aria-labelledby="register-title">
      <h1 id="register-title">Create an account</h1>
      <form onSubmit={handleSubmit} className={styles.form} aria-busy={submitting}>
        <fieldset className={styles.roleGroup}>
          <legend>Account type</legend>
          <div className={styles.roles}>
            <label><input name="role" type="radio" value="child" checked={selectedRole === "child"} onChange={() => setRole("child")} disabled={!childAllowed} />Child</label>
            <label><input name="role" type="radio" value="parent" checked={selectedRole === "parent"} onChange={() => setRole("parent")} disabled={!parentAllowed} />Parent</label>
          </div>
          {options === undefined && <p className={styles.hint} role="status">Checking account options…</p>}
          {options?.message && <p className={styles.hint}>{options.message}</p>}
          {options === null && (
            <p className={styles.hint} role="status">Account options could not load.{" "}
              <button type="button" className={styles.textButton} onClick={() => { setOptions(undefined); setAttempt(attempt + 1); }}>Try again</button>
            </p>
          )}
        </fieldset>
        <div className={styles.field}>
          <label htmlFor="register-display-name">Display name</label>
          <input id="register-display-name" name="display_name" autoComplete="nickname" required />
        </div>
        <div className={styles.field}>
          <label htmlFor="register-username">Username</label>
          <input id="register-username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required />
        </div>
        <div className={styles.field}>
          <label htmlFor="register-password">Password</label>
          <input id="register-password" type="password" name="password" autoComplete="new-password" aria-describedby="password-hint" minLength={6} required />
          <span className={styles.hint} id="password-hint">Use at least 6 characters.</span>
        </div>
        {selectedRole === "parent" && (needsInvite || options === null) && (
          <div className={styles.field}>
            <label htmlFor="parent-invite">Parent invite code{options === null && " (if required)"}</label>
            <input id="parent-invite" name="parent_invite_code" type="password" autoComplete="off" required={Boolean(needsInvite)} />
          </div>
        )}
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <button className={styles.submit} disabled={submitting || (selectedRole === "parent" && options === undefined) || (!childAllowed && !parentAllowed)} type="submit">
          {submitting ? "Creating account…" : "Create account"}
        </button>
      </form>
      <p className={styles.switchPage}>Already have an account? <Link href="/login">Sign in</Link></p>
    </section>
  );
}
