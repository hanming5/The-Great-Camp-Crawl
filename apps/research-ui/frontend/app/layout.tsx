import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { AuthProvider } from "@/lib/auth";
import NavBar from "@/components/NavBar";

export const metadata: Metadata = {
  title: "The Great Camp Crawl | Overnight camp guide",
  description: "Explore and compare overnight youth programs across the United States, Canada, and Mexico.",
  icons: { icon: "/camp-badge.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="antialiased">
      <body>
        <a className="skip-link" href="#main-content">Skip to content</a>
        <AuthProvider>
          <NavBar />
          <main id="main-content" tabIndex={-1} className="site-main">{children}</main>
          <footer className="site-footer"><div>
            <span>The Great Camp Crawl</span>
            <nav aria-label="Footer"><Link href="/camps">Camp catalog</Link><a href="https://jhwodchuck.github.io/The-Great-Camp-Crawl/">Research guide</a></nav>
          </div></footer>
        </AuthProvider>
      </body>
    </html>
  );
}
