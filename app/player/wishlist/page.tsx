"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { trackEvent } from "@/lib/track";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/AuthContext";
import Footer from "@/components/Footer";
import { useThemePreference } from "@/lib/theme";
import MobileNavDrawer from "@/components/MobileNavDrawer";
import SiteNav from "@/components/SiteNav";
import WishlistCalendarFeed from "@/components/WishlistCalendarFeed";
import { categoryLabel } from "@/lib/tournament-labels";

type WishlistTournament = {
  id: string;
  name: string;
  date: string;
  location: string;
  state: string;
  category: string;
  source?: string;
  source_url?: string;
};

function formatDate(dateStr: string): string {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(d);
}

export default function WishlistPage() {
  const router = useRouter();
  const { user, userType, loading: authLoading } = useAuth();
  useThemePreference();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [tournaments, setTournaments] = useState<WishlistTournament[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!authLoading && !user) {
      router.push("/player/login");
    }
  }, [authLoading, user, router]);

  useEffect(() => {
    async function loadWishlist() {
      if (!user || userType !== "player") return;

      setLoading(true);

      // Get wishlist items
      const { data: wishlistData, error: wishlistError } = await supabase
        .from("player_favorite_tournaments")
        .select("tournament_id")
        .eq("player_id", (user as any).id);

      if (wishlistError || !wishlistData?.length) {
        setTournaments([]);
        setLoading(false);
        return;
      }

      const tournamentIds = wishlistData.map(w => w.tournament_id);

      // Get tournament details
      const today = new Date().toISOString().split('T')[0];
      const { data: tournamentsData } = await supabase
        .from("tournaments")
        .select("id, name, date, location, state, category, source, source_url")
        .in("id", tournamentIds)
        .eq("status", "published")
        .gte("date", today)
        .order("date", { ascending: true });

      setTournaments((tournamentsData || []) as WishlistTournament[]);
      setLoading(false);
    }

    if (user && userType === "player") {
      void loadWishlist();
    }
  }, [user, userType]);

  async function removeFromWishlist(tournamentId: string) {
    if (!user) return;

    const { error } = await supabase
      .from("player_favorite_tournaments")
      .delete()
      .eq("player_id", (user as any).id)
      .eq("tournament_id", tournamentId);

    if (!error) {
      trackEvent("wishlist_removed", {
        tournament_id: tournamentId,
      });
      setTournaments(tournaments.filter(t => t.id !== tournamentId));
    }
  }

  if (authLoading || loading) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--background)" }}>
        <div className="loading-message">Loading wishlist...</div>
      </div>
    );
  }

  return (
    <div style={{ background: "var(--background)", minHeight: "100vh" }}>
      <MobileNavDrawer open={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} userType={null} showThemeToggle />

      <section className="hero-bg" style={{ minHeight: "30vh", display: "flex", flexDirection: "column" }}>
        <SiteNav onMenuClick={() => setMobileMenuOpen(true)} />

        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: "2rem" }}>
          <h1 className="hero-title font-display" style={{ textAlign: "center" }}>
            My <span className="highlight">Wishlist</span>
          </h1>
        </div>
      </section>

      <section className="tournament-section">
        <div className="section-container" style={{ maxWidth: "900px" }}>
          <WishlistCalendarFeed />
          {tournaments.length === 0 ? (
            <div className="card" style={{ textAlign: "center", padding: "3rem" }}>
              <h2 className="font-display" style={{ fontSize: "1.5rem", marginBottom: "1rem", color: "var(--text-primary)" }}>
                Your wishlist is empty
              </h2>
              <p style={{ color: "var(--text-secondary)", marginBottom: "1.5rem" }}>
                Browse tournaments and click the heart icon to save them here.
              </p>
              <Link href="/tournaments" className="btn btn-primary" style={{ textDecoration: "none" }}>
                Browse Tournaments
              </Link>
            </div>
          ) : (
            <div style={{ display: "grid", gap: "1rem" }}>
              {tournaments.map(t => (
                <div key={t.id} className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "1rem" }}>
                  <div style={{ flex: 1, minWidth: "200px" }}>
                    <Link href={`/tournaments/${t.id}`} style={{ textDecoration: "none" }}>
                      <h3 style={{ fontWeight: 700, color: "var(--text-primary)", marginBottom: "0.5rem" }}>
                        {t.name}
                      </h3>
                    </Link>
                    <p style={{ color: "var(--text-secondary)", fontSize: "0.875rem", marginBottom: "0.25rem" }}>
                      {formatDate(t.date)} • {t.location}, {t.state}
                    </p>
                    <p style={{ color: "var(--text-muted)", fontSize: "0.75rem" }}>
                      {categoryLabel(t.category)} {t.source && `• Source: ${t.source}`}
                    </p>
                  </div>
                  <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                    <Link href={`/tournaments/${t.id}`} className="btn btn-primary" style={{ padding: "0.5rem 1rem", fontSize: "0.875rem", textDecoration: "none" }}>
                      View Details
                    </Link>
                    {t.source_url && (
                      <a href={t.source_url} target="_blank" rel="noopener noreferrer" className="btn" style={{ padding: "0.5rem 1rem", fontSize: "0.875rem", textDecoration: "none", background: "var(--surface-elevated)", color: "var(--text-primary)" }}>
                        View Source
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => removeFromWishlist(t.id)}
                      className="btn"
                      style={{ padding: "0.5rem 1rem", fontSize: "0.875rem", background: "var(--error)", color: "white", border: "none" }}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <Footer />
    </div>
  );
}
