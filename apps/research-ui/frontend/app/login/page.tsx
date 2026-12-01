"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import styles from "../research-account.module.css";

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const fields = new FormData(event.currentTarget);
    setError("");
    setSubmitting(true);
    try {
      const token = await api.auth.login(String(fields.get("username")), String(fields.get("password")));
      login(token.access_token, token.user);
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in. Please try again.");
      setSubmitting(false);
    }
  }

  return (
    <section className={styles.authCard} aria-labelledby="login-title">
      <h1 id="login-title">Sign in</h1>
      <p className={styles.intro}>Open your camp research dashboard.</p>
      <form onSubmit={handleSubmit} className={styles.form} aria-busy={submitting}>
        <div className={styles.field}>
          <label htmlFor="login-username">Username</label>
          <input id="login-username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required />
        </div>
        <div className={styles.field}>
          <label htmlFor="login-password">Password</label>
          <input id="login-password" name="password" type="password" autoComplete="current-password" required />
        </div>
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <button className={styles.submit} disabled={submitting} type="submit">
          {submitting ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <p className={styles.switchPage}>New here? <Link href="/register">Create an account</Link></p>
    </section>
  );
}
