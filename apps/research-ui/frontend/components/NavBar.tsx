"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth";

export default function NavBar() {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const navItems = user
    ? [["/camps", "Camp catalog"], ["/plans", "Summer plans"], ["/favorites", "Favorites"], ["/dashboard", "Dashboard"]]
    : [["/camps", "Camp catalog"], ["/#destinations", "Destinations"]];

  return (
    <header className="site-header">
      <div className="site-nav">
        <Link href={user ? "/dashboard" : "/"} className="site-brand">
          <Image src="/camp-badge.svg" width={42} height={42} alt="" />
          <span>The Great Camp Crawl</span>
        </Link>
        <nav aria-label="Main navigation" className="nav-links">
          {navItems.map(([href, label]) => (
            <Link key={href} href={href} aria-current={pathname === href || pathname.startsWith(href + "/") ? "page" : undefined}>{label}</Link>
          ))}
        </nav>
        <div className="nav-account">
          {user ? (
            <button type="button" onClick={logout} aria-label={`Sign out of ${user.display_name}'s account`}>Sign out</button>
          ) : <Link href="/login">Sign in</Link>}
        </div>
      </div>
    </header>
  );
}
