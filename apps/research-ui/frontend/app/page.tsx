"use client";

import Image from "next/image";
import Link from "next/link";
import Form from "next/form";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { api, type CampStats } from "@/lib/api";

const destinations = [
  { code: "US", name: "United States", region: "states and territories" },
  { code: "CA", name: "Canada", region: "provinces and territories" },
  { code: "MX", name: "Mexico", region: "states" },
];

export default function Home() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [stats, setStats] = useState<CampStats | null>(null);

  useEffect(() => {
    if (user) router.replace("/dashboard");
  }, [user, router]);

  useEffect(() => {
    if (loading || user) return;
    let current = true;
    api.camps.stats().then(result => { if (current) setStats(result); }).catch(() => {});
    return () => { current = false; };
  }, [loading, user]);

  if (user) return <p role="status">Opening your dashboard…</p>;

  return (
    <div className="guide-home">
      <section className="guide-hero" aria-labelledby="guide-title">
        <div className="guide-hero-copy">
          <h1 id="guide-title">Find an<br />overnight <em>camp.</em></h1>
          <p>Explore youth programs across the United States, Canada, and Mexico. Check ages, costs, and overnight details as you go.</p>
          <Form action="/camps" role="search" className="guide-search">
            <label htmlFor="home-search" className="sr-only">Search by camp name, city, or operator</label>
            <input id="home-search" name="q" type="search" placeholder="Camp name, city, or operator" />
            <button type="submit">Search</button>
          </Form>
          <Link href="/camps" className="guide-link">Browse the full catalog</Link>
        </div>
        <div className="guide-art">
          <Image src="/camp-field-guide.webp" alt="Illustration of a tent beside a mountain lake at sunset" fill preload sizes="(max-width: 760px) 100vw, (max-width: 1280px) 51vw, 600px" />
        </div>
      </section>

      <section id="destinations" className="guide-destinations" aria-labelledby="destinations-title">
        <h2 id="destinations-title">Browse by destination</h2>
        <div className="destination-grid">
          {destinations.map(({ code, name, region }) => {
            const count = stats?.by_country[code] ?? (stats ? 0 : null);
            return (
              <Link key={code} href={`/camps?country=${code}`} className="destination-card">
                <div>
                  <h3>{name}</h3>
                  <p>{count == null ? `Browse by ${region}` : `${count.toLocaleString("en-US")} catalog ${count === 1 ? "record" : "records"}`}</p>
                </div>
                <span className="destination-code" aria-hidden="true">{code}</span>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}

