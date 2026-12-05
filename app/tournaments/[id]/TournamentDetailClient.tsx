"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import BaseLayout from "@/components/BaseLayout";
import SaveButton from "@/components/SaveButton";
import { useToast } from "@/components/Toast";
import { downloadTournamentIcs } from "@/lib/ics";
import { browserShareEnvironment, buildTournamentShare, shareTournament } from "@/lib/share";
import { trackEvent } from "@/lib/track";
import { categoryLabel, detailsCheckedLabel } from "@/lib/tournament-labels";
import { sourceLabel, sourceLinkText } from "@/lib/sources";
import VerifiedBadge from "@/components/VerifiedBadge";
import { isVerifiedTournament, VERIFIED_TITLE } from "@/lib/verified";

interface Tournament {
  id: string;
  name: string;
  date: string;
  end_date?: string;
  location?: string;
  city?: string;
  country?: string;
  country_code?: string;
  rounds?: number;
  fide_rated?: boolean;
  min_rating?: number | null;
  max_rating?: number | null;
  category?: string;
  format?: string;
  organizer_name?: string;
  source_url?: string;
  external_link?: string;
  source?: string;
  scraped_at?: string | null;
}

interface Props {
  tournament: Tournament | null;
}

function formatDate(dateStr: string | undefined): string {
  if (!dateStr) return "";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "UTC"
    }).format(new Date(dateStr));
  } catch {
    return dateStr;
  }
}

function InfoRow({ label, value }: { label: string; value: string }) {
  if (!value || value === "Unknown") return null;
  return (
    <tr style={{ borderBottom: "1px solid var(--border)" }}>
      <td style={{ padding: "0.875rem 1rem", color: "var(--text-muted)", fontWeight: 500, width: "40%" }}>
        {label}
      </td>
      <td style={{ padding: "0.875rem 1rem", color: "var(--text-primary)" }}>
        {value}
      </td>
    </tr>
  );
}

function ratingDisplay(min: number | null | undefined, max: number | null | undefined): string {
  if (min != null && max != null) return `${min}–${max}`;
  if (max != null) return `U${max}`;
  if (min != null) return `Over ${min}`;
  return "";
}

export default function TournamentDetailClient({ tournament }: Props) {
  const { showToast } = useToast();
  const [sharing, setSharing] = useState(false);
  // A ref as well as state: a second tap before the re-render must not open a
  // second share sheet (iOS rejects that with InvalidStateError).
  const sharingRef = useRef(false);

  if (!tournament) {
    return (
      <BaseLayout>
        <div style={{ minHeight: "60vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "1rem" }}>
          <h1 style={{ fontSize: "1.5rem" }}>Tournament Not Found</h1>
          <p style={{ color: "var(--text-secondary)" }}>The requested tournament could not be found.</p>
          <Link href="/tournaments" className="btn btn-primary">Back to Tournaments</Link>
        </div>
      </BaseLayout>
    );
  }

  const checked = detailsCheckedLabel(tournament.scraped_at);
  const dateDisplay = tournament.end_date && tournament.end_date !== tournament.date
    ? `${formatDate(tournament.date)} - ${formatDate(tournament.end_date)}`
    : formatDate(tournament.date);

  const locationDisplay = [
    tournament.city || tournament.location,
    tournament.country || tournament.country_code
  ].filter(Boolean).join(", ");

  async function handleShare(t: Tournament) {
    if (sharingRef.current) return;
    sharingRef.current = true;
    setSharing(true);
    try {
      const outcome = await shareTournament(buildTournamentShare(t), browserShareEnvironment());
      // The native sheet is its own feedback, and a dismissed sheet is not an error.
      if (outcome === "copied") {
        showToast("Link copied", "success");
      } else if (outcome === "failed") {
        showToast("Couldn't share or copy the link, copy it from the address bar instead", "error");
      }
    } finally {
      sharingRef.current = false;
      setSharing(false);
    }
  }

  return (
    <BaseLayout showHero heroTitle={tournament.name}>
      <section className="tournament-section">
        <div className="section-container" style={{ maxWidth: "800px" }}>
          
          {isVerifiedTournament(tournament) && (
            <p style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "1rem", fontSize: "0.875rem", color: "var(--text-secondary)" }}>
              <VerifiedBadge tournament={tournament} />
              {VERIFIED_TITLE}.
            </p>
          )}

          <div className="card" style={{ marginBottom: "1.5rem" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <tbody>
                <InfoRow label="Date" value={dateDisplay} />
                <InfoRow label="Location" value={locationDisplay} />
                <InfoRow label="Organizer" value={tournament.organizer_name || ""} />
                <InfoRow label="Rounds" value={tournament.rounds?.toString() || ""} />
                <InfoRow label="Format" value={tournament.format || ""} />
                <InfoRow label="Category" value={categoryLabel(tournament.category)} />
                <InfoRow label="FIDE Rated" value={tournament.fide_rated ? "Yes" : "No"} />
                <InfoRow label="Rating" value={ratingDisplay(tournament.min_rating, tournament.max_rating)} />
                <InfoRow label="Source" value={sourceLabel(tournament.source)} />
              </tbody>
            </table>
          </div>

          <p style={{ marginBottom: "1.5rem", fontSize: "0.875rem", color: "var(--text-secondary)" }}>
            {checked ? `${checked}. ` : ""}
            Dates and entry details can change, so confirm them on the organizer&apos;s page before you travel.{" "}
            <Link
              href={`/feedback?type=data&tournament=${encodeURIComponent(tournament.id)}&from=${encodeURIComponent(`/tournaments/${tournament.id}`)}`}
              style={{ color: "var(--primary-text)", textDecoration: "underline" }}
            >
              Report wrong info
            </Link>
          </p>

          <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
            <SaveButton tournamentId={tournament.id} showLabel />

            {tournament.source_url && (
              <a href={tournament.source_url} target="_blank" rel="noopener noreferrer"
                className="btn btn-primary" style={{ textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
                {sourceLinkText(tournament.source)}
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                  <polyline points="15 3 21 3 21 9" />
                  <line x1="10" y1="14" x2="21" y2="3" />
                </svg>
              </a>
            )}
            
            {tournament.external_link && (
              <a href={tournament.external_link} target="_blank" rel="noopener noreferrer"
                className="btn" style={{ textDecoration: "none", background: "var(--surface-elevated)", border: "2px solid var(--border)" }}>
                Official Website
              </a>
            )}

            <button
              type="button"
              onClick={() => {
                downloadTournamentIcs({
                  id: tournament.id,
                  name: tournament.name,
                  date: tournament.date,
                  end_date: tournament.end_date,
                  location: locationDisplay,
                });
                trackEvent("calendar_downloaded", {
                  tournament_id: tournament.id,
                });
              }}
              className="btn"
              style={{ background: "var(--surface-elevated)", border: "2px solid var(--border)", color: "var(--text-primary)" }}
            >
              Add to Calendar
            </button>

            <button
              type="button"
              onClick={() => handleShare(tournament)}
              disabled={sharing}
              aria-label="Share this tournament"
              className="btn"
              style={{ background: "var(--surface-elevated)", border: "2px solid var(--border)", color: "var(--text-primary)", display: "inline-flex", alignItems: "center", gap: "0.5rem" }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                <circle cx="18" cy="5" r="3" />
                <circle cx="6" cy="12" r="3" />
                <circle cx="18" cy="19" r="3" />
                <line x1="8.6" y1="13.5" x2="15.4" y2="17.5" />
                <line x1="15.4" y1="6.5" x2="8.6" y2="10.5" />
              </svg>
              Share
            </button>

            <Link href="/tournaments" className="btn" style={{ background: "transparent", border: "2px solid var(--border)", color: "var(--text-secondary)" }}>
              ← Back
            </Link>
          </div>
        </div>
      </section>
    </BaseLayout>
  );
}
