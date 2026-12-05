"use client";

import { useState } from "react";
import BaseLayout from "@/components/BaseLayout";
import { EMBED_DEFAULT_LIMIT, EMBED_MAX_LIMIT, embedSearch, embedSnippet, type EmbedCategory, type EmbedTheme } from "@/lib/embed";
import { trackEvent } from "@/lib/track";

const cardHeading: React.CSSProperties = { fontSize: "1.5rem", fontWeight: 700, marginBottom: "1rem", color: "var(--text-primary)" };
const bodyText: React.CSSProperties = { color: "var(--text-secondary)", lineHeight: 1.8 };
const field: React.CSSProperties = { display: "flex", flexDirection: "column", gap: "0.35rem", fontSize: "0.875rem", color: "var(--text-secondary)" };
const input: React.CSSProperties = {
  padding: "0.5rem 0.75rem",
  borderRadius: "8px",
  border: "1px solid var(--border)",
  background: "var(--surface)",
  color: "var(--text-primary)",
  font: "inherit",
};

export default function WidgetPage() {
  const [country, setCountry] = useState("GB");
  const [category, setCategory] = useState<EmbedCategory | "">("");
  const [fideOnly, setFideOnly] = useState(false);
  const [theme, setTheme] = useState<EmbedTheme>("light");
  const [limit, setLimit] = useState(EMBED_DEFAULT_LIMIT);
  const [copied, setCopied] = useState(false);

  const code = /^[A-Za-z]{2}$/.test(country.trim()) ? country.trim().toUpperCase() : null;
  const options = { country: code, category: category || null, fideOnly, theme, limit };
  const snippet = embedSnippet(options);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      trackEvent("widget_copy", { country: code ?? "all" });
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <BaseLayout
      showHero={true}
      heroTitle={<>Tournament <span className="highlight">widget</span></>}
      heroDescription="A live list of upcoming tournaments for your club or federation site. One iframe, free, no key."
    >
      <section className="tournament-section">
        <div className="section-container" style={{ maxWidth: "900px" }}>
          <div className="card" style={{ marginBottom: "2rem" }}>
            <h2 className="font-display" style={cardHeading}>Set it up</h2>
            <p style={{ ...bodyText, marginBottom: "1.25rem" }}>
              The widget shows the next tournaments TourneyRadar lists, soonest first, and each one opens its page here in a
              new tab. It updates with every weekly scrape, so there is nothing to maintain on your side.
            </p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "1rem", marginBottom: "1.25rem" }}>
              <label style={field}>
                Country code
                <input style={input} value={country} maxLength={2} placeholder="All" onChange={(e) => setCountry(e.target.value)} aria-describedby="country-help" />
                <span id="country-help" style={{ fontSize: "0.75rem" }}>
                  Two letters, like GB or IN. Empty for worldwide.
                </span>
              </label>
              <label style={field}>
                Time control
                <select style={input} value={category} onChange={(e) => setCategory(e.target.value as EmbedCategory | "")}>
                  <option value="">Any</option>
                  <option value="Classical">Classical</option>
                  <option value="Rapid">Rapid</option>
                  <option value="Blitz">Blitz</option>
                </select>
              </label>
              <label style={field}>
                Theme
                <select style={input} value={theme} onChange={(e) => setTheme(e.target.value as EmbedTheme)}>
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                  <option value="auto">Follow the visitor</option>
                </select>
              </label>
              <label style={field}>
                Rows
                <input style={input} type="number" min={1} max={EMBED_MAX_LIMIT} value={limit} onChange={(e) => setLimit(Math.min(EMBED_MAX_LIMIT, Math.max(1, Number(e.target.value) || 1)))} />
              </label>
              <label style={{ ...field, flexDirection: "row", alignItems: "center", gap: "0.5rem", alignSelf: "end", paddingBottom: "0.6rem" }}>
                <input type="checkbox" checked={fideOnly} onChange={(e) => setFideOnly(e.target.checked)} />
                FIDE rated only
              </label>
            </div>

            <div className="code-block-wrap">
              <div className="code-block-header">
                <span className="code-block-label">Paste into your page</span>
                <button type="button" className="code-block-copy" onClick={copy}>
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
              <pre className="code-block" style={{ whiteSpace: "pre-wrap", wordBreak: "break-all" }}>
                <code>{snippet}</code>
              </pre>
            </div>
          </div>

          <div className="card" style={{ marginBottom: "2rem" }}>
            <h2 className="font-display" style={cardHeading}>Preview</h2>
            <iframe
              key={embedSearch(options)}
              src={`/embed${embedSearch(options)}`}
              title="Widget preview"
              width="100%"
              height={520}
              style={{ border: 0, borderRadius: 12, maxWidth: 640, display: "block", background: "var(--background)" }}
            />
          </div>

          <div className="card" style={{ marginBottom: "2rem" }}>
            <h2 className="font-display" style={cardHeading}>Good to know</h2>
            <ul style={{ ...bodyText, paddingLeft: "1.25rem" }}>
              <li>
                Options go in the iframe&apos;s URL: <code className="inline-code">country</code>,{" "}
                <code className="inline-code">category</code> (classical, rapid or blitz), <code className="inline-code">fide=1</code>,{" "}
                <code className="inline-code">limit</code> (up to {EMBED_MAX_LIMIT}) and <code className="inline-code">theme</code>{" "}
                (light, dark or auto).
              </li>
              <li>It shows only public tournament data and needs no account, key or script on your site.</li>
              <li>Need the raw data instead of a list? The free API on the API Docs page serves the same tournaments as JSON.</li>
            </ul>
          </div>
        </div>
      </section>
    </BaseLayout>
  );
}
