"use client";

// The tournament finder other sites put in an <iframe>. It reads its options from the URL, asks Supabase's public read
// API for the next published tournaments (the same rows and policy the site uses), and links each one to its page here
// in a new tab. The page itself is static, so a busy embedding site costs no server render per view.

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { embedDateRange, embedQuery, parseEmbedOptions } from "@/lib/embed";
import { categoryLabel } from "@/lib/tournament-labels";
import { countryCodeToName } from "@/lib/countryMap";

interface Row {
  id: string;
  name: string;
  date: string;
  end_date: string | null;
  city: string | null;
  country: string | null;
  country_code: string | null;
  category: string | null;
  fide_rated: boolean | null;
}

type State = { status: "loading" } | { status: "ok"; rows: Row[] } | { status: "error" };

export default function EmbedWidget() {
  const params = useSearchParams();
  const options = parseEmbedOptions(new URLSearchParams(params.toString()));
  const query = embedQuery(options, new Date().toISOString().slice(0, 10));
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const [state, setState] = useState<State>(url && key ? { status: "loading" } : { status: "error" });

  useEffect(() => {
    if (options.theme !== "auto") document.documentElement.setAttribute("data-theme", options.theme);
  }, [options.theme]);

  useEffect(() => {
    if (!url || !key) return;
    let cancelled = false;
    fetch(`${url}/rest/v1/tournaments?${query}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } })
      .then((res) => (res.ok ? (res.json() as Promise<Row[]>) : Promise.reject(new Error(String(res.status)))))
      .then((rows) => {
        if (!cancelled) setState({ status: "ok", rows });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [query, url, key]);

  const where = options.country ? countryCodeToName(options.country) ?? options.country : "worldwide";
  const heading = `Upcoming chess tournaments${options.country ? ` in ${where}` : ""}`;
  // Country pages are lower-case only (middleware redirects anything else).
  const listLink = options.country ? `/country/${options.country.toLowerCase()}` : "/tournaments";

  return (
    <div className="embed-widget">
      <div className="embed-head">
        <span className="embed-title">{heading}</span>
        <a className="embed-brand" href="/" target="_blank" rel="noopener">
          TourneyRadar
        </a>
      </div>

      {state.status === "loading" && <p className="embed-note">Loading tournaments...</p>}
      {state.status === "error" && (
        <p className="embed-note">
          Could not load tournaments right now.{" "}
          <a href={listLink} target="_blank" rel="noopener">
            See them on TourneyRadar
          </a>
          .
        </p>
      )}
      {state.status === "ok" && state.rows.length === 0 && <p className="embed-note">No upcoming tournaments match these filters yet.</p>}
      {state.status === "ok" && state.rows.length > 0 && (
        <ul className="embed-list">
          {state.rows.map((t) => {
            const place = [t.city, t.country].filter(Boolean).join(", ");
            return (
              <li key={t.id}>
                <a href={`/tournaments/${encodeURIComponent(t.id)}`} target="_blank" rel="noopener" className="embed-row">
                  <span className="embed-name">{t.name}</span>
                  <span className="embed-meta">
                    {embedDateRange(t.date, t.end_date)}
                    {place ? ` · ${place}` : ""}
                  </span>
                  <span className="embed-tags">
                    {t.category && <span className="embed-tag">{categoryLabel(t.category)}</span>}
                    {t.fide_rated && <span className="embed-tag embed-tag-fide">FIDE rated</span>}
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      )}

      <a className="embed-more" href={listLink} target="_blank" rel="noopener">
        All tournaments {options.country ? `in ${where}` : ""} on TourneyRadar
      </a>
    </div>
  );
}
