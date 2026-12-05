"use client";

import "leaflet/dist/leaflet.css";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { useAuth } from "@/lib/AuthContext";
import { COUNTRY_COORDINATES } from "@/lib/geocoding";
import Footer from "@/components/Footer";
import SaveButton from "@/components/SaveButton";
import { useToast } from "@/components/Toast";
import { trackEvent } from "@/lib/track";
import { useThemePreference } from "@/lib/theme";
import MobileNavDrawer from "@/components/MobileNavDrawer";
import SiteNav from "@/components/SiteNav";
import Hero from "@/components/Hero";
import ReferralCapture from "@/components/ReferralCapture";
import { categoryLabel } from '@/lib/tournament-labels';
import VerifiedBadge from "@/components/VerifiedBadge";

const MapContainer = dynamic(
  () => import("react-leaflet").then((m) => m.MapContainer),
  { ssr: false },
);
const TileLayer = dynamic(() => import("react-leaflet").then((m) => m.TileLayer), { ssr: false });
const Marker = dynamic(() => import("react-leaflet").then((m) => m.Marker), { ssr: false });
const Popup = dynamic(() => import("react-leaflet").then((m) => m.Popup), { ssr: false });
const MarkerClusterGroup = dynamic(
  () => import("react-leaflet-cluster").then((m) => m.default as unknown as React.ComponentType<any>),
  { ssr: false },
);

type MapView = "nearby" | "europe" | "world";

interface Tournament {
  id: string;
  name: string;
  date: string;
  end_date?: string;
  city?: string;
  state?: string;
  location?: string;
  country?: string;
  country_code?: string;
  category?: string;
  fide_rated?: boolean;
  source?: string | null;
  lat?: number;
  lng?: number;
  source_url?: string;
  external_link?: string;
  created_at?: string;
}

type FilterState = {
  search: string;
  category: string;
  state: string;
  country: string;
  fideRated: "all" | "yes" | "no";
  startDate: string;
  endDate: string;
};

interface Props {
  initialTournaments: Tournament[];
  stats: {
    total: number;
    countries: number;
    mapped: number;
  };
}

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

function normalizeString(v: unknown): string {
  return String(v ?? "").trim();
}

// Query param keys for shareable filter links. Kept short and separate from
// the FilterState field names since these end up in a URL someone pastes.
const FILTER_PARAMS = {
  search: "q",
  category: "category",
  state: "state",
  country: "country",
  fideRated: "fide",
  startDate: "start",
  endDate: "end",
} as const;

function buildFilterQueryString(filters: FilterState): string {
  const params = new URLSearchParams();
  if (filters.search.trim()) params.set(FILTER_PARAMS.search, filters.search.trim());
  if (filters.category !== "All") params.set(FILTER_PARAMS.category, filters.category);
  if (filters.state !== "All") params.set(FILTER_PARAMS.state, filters.state);
  if (filters.country !== "All") params.set(FILTER_PARAMS.country, filters.country);
  if (filters.fideRated !== "all") params.set(FILTER_PARAMS.fideRated, filters.fideRated);
  if (filters.startDate) params.set(FILTER_PARAMS.startDate, filters.startDate);
  if (filters.endDate) params.set(FILTER_PARAMS.endDate, filters.endDate);
  return params.toString();
}

function parseFiltersFromQuery(search: string): Partial<FilterState> | null {
  const params = new URLSearchParams(search);
  const next: Partial<FilterState> = {};

  const q = params.get(FILTER_PARAMS.search);
  if (q) next.search = q;
  const category = params.get(FILTER_PARAMS.category);
  if (category) next.category = category;
  const state = params.get(FILTER_PARAMS.state);
  if (state) next.state = state;
  const country = params.get(FILTER_PARAMS.country);
  if (country) next.country = country;
  const fide = params.get(FILTER_PARAMS.fideRated);
  if (fide === "yes" || fide === "no") next.fideRated = fide;
  const start = params.get(FILTER_PARAMS.startDate);
  if (start) next.startDate = start;
  const end = params.get(FILTER_PARAMS.endDate);
  if (end) next.endDate = end;

  return Object.keys(next).length > 0 ? next : null;
}

function isWithinDateRange(dateStr: string, start: string, end: string): boolean {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return true;
  const startD = start ? new Date(start) : null;
  const endD = end ? new Date(end) : null;
  if (startD && !Number.isNaN(startD.getTime()) && d < startD) return false;
  if (endD && !Number.isNaN(endD.getTime())) {
    const inclusiveEnd = new Date(endD);
    inclusiveEnd.setHours(23, 59, 59, 999);
    if (d > inclusiveEnd) return false;
  }
  return true;
}

export default function HomePageClient({ initialTournaments, stats }: Props) {
  const { userType, loading: authLoading } = useAuth();
  const { showToast } = useToast();
  const [mapView, setMapView] = useState<MapView>("europe");
  const [nearbyCenter, setNearbyCenter] = useState<[number, number] | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  useThemePreference();

  // Reads the tr_geo_country cookie middleware.ts sets from Vercel's edge geo
  // header. Client-side, not read server-side in a page.tsx server component,
  // so the homepage itself stays statically cacheable rather than forced
  // dynamic per request. Absent in local dev and on non-Vercel hosts, and
  // absent for any country not in COUNTRY_COORDINATES, both of which just
  // leave the existing Europe default in place, no broken state either way.
  useEffect(() => {
    // ?demoCountry=XX overrides the cookie for screen-recording/screenshot
    // captures, which drive a URL directly and can't set a cookie first.
    const params = new URLSearchParams(window.location.search);
    const override = params.get("demoCountry");
    const match = document.cookie.match(/(?:^|; )tr_geo_country=([^;]+)/);
    const code = override || (match ? decodeURIComponent(match[1]) : null);
    const coords = code ? COUNTRY_COORDINATES[code] : undefined;
    if (coords) {
      // Reads the cookie/URL, which the server can't see, so this has to run after mount.
      // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR-safe post-mount read
      setNearbyCenter([coords.lat, coords.lng]);
      setMapView("nearby");
    }
  }, []);

  const [filters, setFilters] = useState<FilterState>({
    search: "",
    category: "All",
    state: "All",
    country: "All",
    fideRated: "all",
    startDate: "",
    endDate: "",
  });

  const [markerIcon, setMarkerIcon] = useState<import("leaflet").DivIcon | null>(null);

  // Pre-fill filters from a shared link's query params on first load, then
  // scroll to the filtered results so the recipient doesn't land on the hero.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const parsed = parseFiltersFromQuery(window.location.search);
    if (!parsed) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR-safe post-mount read of the URL
    setFilters((prev) => ({ ...prev, ...parsed }));
    document.getElementById("tournaments")?.scrollIntoView({ behavior: "smooth" });
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function setupMarkerIcon() {
      const L = await import("leaflet");
      const icon = L.divIcon({
        className: "tournament-marker",
        html: `
          <div style="
            width: 32px;
            height: 32px;
            background: linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%);
            border: 3px solid white;
            border-radius: 50%;
            box-shadow: 0 3px 10px rgba(0,0,0,0.3);
            display: flex;
            align-items: center;
            justify-content: center;
          ">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="white">
              <path d="M19 22H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h3l2-3h4l2 3h3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2z"/>
              <circle cx="12" cy="13" r="4" fill="white" stroke="white"/>
            </svg>
          </div>
        `,
        iconSize: [32, 32],
        iconAnchor: [16, 32],
        popupAnchor: [0, -32],
      });
      if (!cancelled) setMarkerIcon(icon);
    }

    setupMarkerIcon();
    return () => {
      cancelled = true;
    };
  }, []);

  const states = useMemo(() => {
    const unique = new Set(
      initialTournaments
        .map((t) => normalizeString(t.state))
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b)),
    );
    return ["All", ...Array.from(unique)];
  }, [initialTournaments]);

  const countries = useMemo(() => {
    const unique = new Set(
      initialTournaments
        .map((t) => normalizeString(t.country))
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b)),
    );
    return ["All", ...Array.from(unique)];
  }, [initialTournaments]);

  const TABLE_PAGE_SIZE = 24;
  const [tablePage, setTablePage] = useState(1);

  const filtered = useMemo(() => {
    const search = filters.search.trim().toLowerCase();

    return initialTournaments.filter((t) => {
      const name = normalizeString(t.name);
      const category = normalizeString(t.category);
      const st = normalizeString(t.state);
      const country = normalizeString(t.country);
      const location = normalizeString(t.location);

      if (search) {
        const hay = `${name} ${location} ${st} ${t.id}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }

      if (filters.category !== "All" && category.toLowerCase() !== filters.category.toLowerCase()) {
        return false;
      }

      if (filters.state !== "All" && st.toLowerCase() !== filters.state.toLowerCase()) {
        return false;
      }

      if (filters.country !== "All" && country.toLowerCase() !== filters.country.toLowerCase()) {
        return false;
      }

      if (filters.fideRated === "yes" && !t.fide_rated) return false;
      if (filters.fideRated === "no" && t.fide_rated) return false;

      if (!isWithinDateRange(t.date, filters.startDate, filters.endDate)) return false;

      return true;
    });
  }, [filters, initialTournaments]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / TABLE_PAGE_SIZE));

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- resets pagination when filters change
    setTablePage(1);
  }, [filters]);

  const paginated = useMemo(
    () => filtered.slice((tablePage - 1) * TABLE_PAGE_SIZE, tablePage * TABLE_PAGE_SIZE),
    [filtered, tablePage],
  );

  const mapConfig = useMemo(() => {
    if (mapView === "nearby" && nearbyCenter) {
      // Zoom 4 matches the Europe preset's proven level: a country plus its
      // immediate neighbours, not just the one country in isolation.
      return { center: nearbyCenter, zoom: 4 };
    }
    if (mapView === "europe") {
      return { center: [48.8566, 2.3522] as [number, number], zoom: 4 };
    }
    return { center: [30, 0] as [number, number], zoom: 2 };
  }, [mapView, nearbyCenter]);

  // Tell FeedbackPrompt the user got value (used a filter / opened a tournament),
  // so it can fire the feedback nudge at a value moment instead of waiting on time.
  const markEngaged = () => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("tr:engaged"));
    }
  };

  return (
    <>
      {/* Reads ?ref=CODE for the invite-a-friend flow (issue #123). Renders nothing. */}
      <ReferralCapture />

      {/* Mobile Menu Overlay */}
      <MobileNavDrawer
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        userType={authLoading ? null : userType}
        showThemeToggle
      />

      <SiteNav onMenuClick={() => setMobileMenuOpen(true)} />

      <Hero stats={stats} tournaments={initialTournaments} />

      <section id="tournaments" className="tournament-section">
        <div className="section-container">
          <div className="section-header">
            <h2 className="section-title font-display">
              Tournament <span className="highlight">Explorer</span>
            </h2>
            <p className="section-description">
              Browse upcoming chess tournaments, filter by location and category, and register for events that
              match your skill level.
            </p>
          </div>

          <div className="card">
            <div style={{ marginBottom: "1.5rem" }}>
              <h3 className="font-display" style={{ fontSize: "1.25rem", fontWeight: 700, color: "var(--text-primary)" }}>
                Live Tournament Map
              </h3>
              <p style={{ color: "var(--text-secondary)", marginTop: "0.25rem" }}>
                Click any marker for details.
              </p>
            </div>

            <div className="view-toggle" style={{ marginBottom: "1.25rem" }}>
              {nearbyCenter && (
                <button
                  type="button"
                  className={mapView === "nearby" ? "active" : ""}
                  onClick={() => setMapView("nearby")}
                >
                  Nearby
                </button>
              )}
              <button
                type="button"
                className={mapView === "europe" ? "active" : ""}
                onClick={() => setMapView("europe")}
              >
                Europe
              </button>
              <button
                type="button"
                className={mapView === "world" ? "active" : ""}
                onClick={() => setMapView("world")}
              >
                World
              </button>
            </div>

            <div id="map" style={{ height: "550px", borderRadius: "16px", overflow: "hidden" }}>
              <MapContainer key={mapView} center={mapConfig.center} zoom={mapConfig.zoom} scrollWheelZoom style={{ height: "100%", width: "100%" }}>
                <TileLayer
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                  url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                />

                <MarkerClusterGroup chunkedLoading>
                  {filtered
                    .filter((t) => Number.isFinite(t.lat) && Number.isFinite(t.lng))
                    .map((t) => (
                      <Marker key={t.id} position={[t.lat!, t.lng!]} icon={markerIcon ?? undefined} title={t.name} alt={t.name}>
                        <Popup>
                          <div style={{ minWidth: 220, padding: "4px" }}>
                            <div style={{ fontWeight: 700, color: "#1a1a1a", marginBottom: 8, fontSize: 14, lineHeight: 1.3 }}>
                              {t.name}
                            </div>
                            <div style={{ color: "#666", fontSize: 13, marginBottom: 4 }}>
                              {t.city || t.location}{t.country_code ? `, ${t.country_code}` : ''}
                            </div>
                            <div style={{ color: "#666", fontSize: 13, marginBottom: 12 }}>
                              {formatDate(t.date)}
                            </div>
                            <a
                              href={`/tournaments/${t.id}`}
                              style={{
                                display: "inline-block",
                                background: "#3b82f6",
                                color: "white",
                                padding: "6px 14px",
                                borderRadius: 6,
                                fontSize: 13,
                                fontWeight: 600,
                                textDecoration: "none"
                              }}
                            >
                              View Details →
                            </a>
                          </div>
                        </Popup>
                      </Marker>
                    ))}
                </MarkerClusterGroup>
              </MapContainer>
            </div>
          </div>

          <div className="card">
            <div style={{ marginBottom: "1.5rem" }}>
              <h3 className="font-display" style={{ fontSize: "1.25rem", fontWeight: 700, color: "var(--text-primary)" }}>
                Filters
              </h3>
              <p style={{ color: "var(--text-secondary)", marginTop: "0.25rem" }}>
                Search and refine tournaments. Updates apply instantly to both the map and table.
              </p>
            </div>

            <div className="filters-grid">
              <div className="filter-group">
                <label htmlFor="tournament-search">Search</label>
                <input
                  id="tournament-search"
                  className="form-input"
                  placeholder="Tournament name..."
                  aria-label="Search tournaments by name"
                  value={filters.search}
                  onChange={(e) => { markEngaged(); setFilters((p) => ({ ...p, search: e.target.value })); }}
                />
              </div>

              <div className="filter-group">
                <label htmlFor="filter-1">Category</label>
                <select id="filter-1"
                  className="form-select"
                  value={filters.category}
                  onChange={(e) => setFilters((p) => ({ ...p, category: e.target.value }))}
                >
                  <option>All</option>
                  <option>Classical</option>
                  <option>Blitz</option>
                  <option>Rapid</option>
                  <option>Under 1800</option>
                  <option>Age Group</option>
                </select>
              </div>

              <div className="filter-group">
                <label htmlFor="filter-2">State</label>
                <select id="filter-2"
                  className="form-select"
                  value={filters.state}
                  onChange={(e) => setFilters((p) => ({ ...p, state: e.target.value }))}
                >
                  {states.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div className="filter-group">
                <label htmlFor="filter-3">Country</label>
                <select id="filter-3"
                  className="form-select"
                  value={filters.country}
                  onChange={(e) => setFilters((p) => ({ ...p, country: e.target.value }))}
                >
                  {countries.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="filter-group">
                <label htmlFor="filter-4">FIDE Rated</label>
                <select id="filter-4"
                  className="form-select"
                  value={filters.fideRated}
                  onChange={(e) =>
                    setFilters((p) => ({ ...p, fideRated: e.target.value as FilterState["fideRated"] }))
                  }
                >
                  <option value="all">All</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              </div>

              <div className="filter-group">
                <label htmlFor="filter-5">Start Date</label>
                <input id="filter-5"
                  type="date"
                  className="form-input"
                  value={filters.startDate}
                  onChange={(e) => setFilters((p) => ({ ...p, startDate: e.target.value }))}
                />
              </div>

              <div className="filter-group">
                <label htmlFor="filter-6">End Date</label>
                <input id="filter-6"
                  type="date"
                  className="form-input"
                  value={filters.endDate}
                  onChange={(e) => setFilters((p) => ({ ...p, endDate: e.target.value }))}
                />
              </div>

              <div className="filter-group">
                <label>&nbsp;</label>
                <button
                  type="button"
                  className="btn"
                  style={{
                    width: "100%",
                    background: "var(--surface-elevated)",
                    border: "2px solid var(--border)",
                    color: "var(--text-primary)",
                  }}
                  onClick={() =>
                    setFilters({
                      search: "",
                      category: "All",
                      state: "All",
                      country: "All",
                      fideRated: "all",
                      startDate: "",
                      endDate: "",
                    })
                  }
                >
                  Clear Filters
                </button>
              </div>

              <div className="filter-group">
                <label>&nbsp;</label>
                <button
                  type="button"
                  className="btn"
                  style={{
                    width: "100%",
                    background: "var(--surface-elevated)",
                    border: "2px solid var(--border)",
                    color: "var(--text-primary)",
                  }}
                  onClick={async () => {
                    const qs = buildFilterQueryString(filters);
                    const shareUrl = `${window.location.origin}${window.location.pathname}${qs ? `?${qs}` : ""}#tournaments`;
                    trackEvent("share_filters", { has_filters: Boolean(qs) });

                    if (navigator.share) {
                      try {
                        await navigator.share({ title: "TourneyRadar tournaments", url: shareUrl });
                        return;
                      } catch {
                        // User cancelled the share sheet, or it's unsupported for this
                        // context. Fall through to clipboard copy either way.
                      }
                    }

                    try {
                      await navigator.clipboard.writeText(shareUrl);
                      showToast("Link copied, filters included", "success");
                    } catch {
                      showToast("Couldn't copy the link, copy it from the address bar instead", "error");
                    }
                  }}
                >
                  Share Filters
                </button>
              </div>
            </div>

            <div style={{ textAlign: 'right', marginBottom: '0.75rem', fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
              Find this useful?{' '}
              <a
                href="https://github.com/AnayDhawan/tourneyradar"
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: 'var(--primary)', fontWeight: 700 }}
                onClick={() => trackEvent('star_link', { src: 'home_nudge' })}
              >
                Star us on GitHub
              </a>
            </div>

            <div
              aria-live="polite"
              role="status"
              style={{
                position: 'absolute',
                width: 1,
                height: 1,
                padding: 0,
                margin: -1,
                overflow: 'hidden',
                clip: 'rect(0, 0, 0, 0)',
                whiteSpace: 'nowrap',
                border: 0,
              }}
            >
              {filtered.length === 0
                ? filters.search
                  ? `No tournaments match "${filters.search}"`
                  : "No tournaments match your filters"
                : `${filtered.length} tournament${filtered.length === 1 ? "" : "s"} found${
                    filters.search ? ` for "${filters.search}"` : ""
                  }, showing ${paginated.length} on page ${tablePage} of ${totalPages}`}
            </div>

            <div className="table-container">
              <div className="table-wrapper">
                {filtered.length === 0 ? (
                  <div className="loading-message">No tournaments match your filters.</div>
                ) : (
                  <table>
                    <thead>
                      <tr>
                        <th>Tournament</th>
                        <th>Location</th>
                        <th>Date</th>
                        <th>Category</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginated.map((t) => (
                        <tr key={t.id} className="table-row">
                          <td>
                            <div style={{ fontWeight: 800, color: "var(--text-primary)" }}>
                              <VerifiedBadge tournament={t} />
                              {(t.fide_rated || t.name.toLowerCase().includes('fide')) && (
                                <span className="badge badge-fide">FIDE</span>
                              )}
                              {t.name}
                            </div>
                            <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
                              ID: {t.id}
                            </div>
                          </td>
                          <td data-label="Location">
                            <div style={{
                              fontWeight: 600,
                              maxWidth: 200,
                              display: '-webkit-box',
                              WebkitLineClamp: 2,
                              WebkitBoxOrient: 'vertical',
                              overflow: 'hidden',
                              wordBreak: 'break-word',
                            }}>
                              {t.city || t.location || 'TBA'}
                              {t.country_code ? `, ${t.country_code}` : ''}
                            </div>
                            <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
                              {t.state || t.country || ''}
                            </div>
                          </td>
                          <td data-label="Date" style={{ fontWeight: 600 }}>{formatDate(t.date)}</td>
                          <td data-label="Category">
                            <span className="badge">{categoryLabel(t.category)}</span>
                          </td>
                          <td>
                            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                              <Link
                                href={`/tournaments/${t.id}`}
                                className="btn btn-primary"
                                style={{ padding: "0.5rem 0.9rem", borderRadius: 10, fontSize: 14 }}
                                onClick={markEngaged}
                              >
                                View Details
                              </Link>
                              <SaveButton tournamentId={t.id} style={{ width: "2.25rem", height: "2.25rem" }} />
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              {filtered.length > 0 && totalPages > 1 && (
                <div className="table-pagination" aria-label="Table pagination">
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ padding: "0.5rem 1rem", fontSize: 14 }}
                    onClick={() => setTablePage((p) => Math.max(1, p - 1))}
                    disabled={tablePage === 1}
                  >
                    Previous
                  </button>
                  <span style={{ fontSize: 14, color: "var(--text-secondary)" }}>
                    Page {tablePage} of {totalPages}
                  </span>
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ padding: "0.5rem 1rem", fontSize: 14 }}
                    onClick={() => setTablePage((p) => Math.min(totalPages, p + 1))}
                    disabled={tablePage === totalPages}
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="marketing-band marketing-band-muted">
        <div className="marketing-band-inner">
          <div>
            <p className="marketing-kicker">Why TourneyRadar</p>
            <h2>Built by a chess player, for chess players.</h2>
            <p>
              Finding your next over-the-board tournament shouldn&apos;t mean digging through a dozen
              federation sites. TourneyRadar pulls them all into one free, open-source map.
            </p>
          </div>
          <div className="marketing-band-actions">
            <Link href="/tournaments" className="btn btn-primary">
              Browse Tournaments
            </Link>
            <Link href="/about" className="btn btn-outline-muted">
              About
            </Link>
          </div>
        </div>
      </section>

      <section className="feature-grid-section">
        <p className="marketing-kicker">What is inside</p>
        <h2 style={{ fontSize: "1.5rem", fontWeight: 700, color: "var(--text-primary)" }}>
          Everything a player needs.
        </h2>

        <div className="feature-grid">
          <Link href="/docs" className="feature-card">
            <p className="marketing-kicker">Docs &amp; guides</p>
            <h3>Guides worth reading</h3>
            <p>
              How to register for FIDE-rated events, how TR helps you sign up, and how to find a
              tournament near you.
            </p>
            <span className="feature-card-cta">
              Read the docs
              <ArrowIcon />
            </span>
          </Link>

          <Link href="/updates" className="feature-card">
            <p className="marketing-kicker">Updates</p>
            <h3>What&apos;s new</h3>
            <p>See what shipped recently, from new filters to this site redesign.</p>
            <span className="feature-card-cta">
              View updates
              <ArrowIcon />
            </span>
          </Link>

          <Link href="/player/wishlist" className="feature-card">
            <p className="marketing-kicker">Wishlist</p>
            <h3>Save tournaments, get notified</h3>
            <p>
              Save tournaments you care about and get a weekly digest matching your categories and
              location.
            </p>
            <span className="feature-card-cta">
              Open wishlist
              <ArrowIcon />
            </span>
          </Link>

          <Link href="/api-docs" className="feature-card">
            <p className="marketing-kicker">API</p>
            <h3>Build on TR&apos;s data</h3>
            <p>Free public API for the same tournament data that powers this site.</p>
            <span className="feature-card-cta">
              Read API docs
              <ArrowIcon />
            </span>
          </Link>
        </div>
      </section>

      <section className="marketing-band">
        <div className="marketing-band-inner">
          <div>
            <h2 style={{ fontSize: "1.25rem" }}>Free &amp; open source, built by chess players.</h2>
            <p>Every line of code is public. Star it, fork it, or send a PR.</p>
          </div>
          <div className="marketing-band-actions">
            <a
              href="https://github.com/AnayDhawan/tourneyradar"
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-outline-muted"
              onClick={() => trackEvent("star_link", { src: "homepage_closing" })}
            >
              Star on GitHub
            </a>
          </div>
        </div>
      </section>

      <Footer />
    </>
  );
}

function ArrowIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M7 17L17 7M17 7H8M17 7V16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
