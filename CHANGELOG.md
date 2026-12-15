# Changelog

All notable changes to this project are documented here. Format based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); this project follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Widget embedding instructions for WordPress.com, Squarespace, and Wix.
- English Chess Federation calendar as a second source (#293): `scripts/scrape-ecf.ts` (`npm run scrape:ecf`, `-- --dry-run` to write nothing) reads the ECF's public events API, skips online events and non-tournaments, skips events Chess-Results already lists, and writes only new or changed `ecf_` rows. The weekly job is off until the `ENABLE_ECF` repository variable is `true`. Tournament pages name their source and link back to it.
- Embeddable tournament widget: a club or federation site can frame `/embed` to show the next tournaments, filtered by `country`, `category`, `fide=1`, `limit` and `theme`, each linking to its page here in a new tab. `/widget` builds the snippet with a live preview. The page is static and fetches the list in the browser, so framing sites cost no server render; it is the one path other sites may frame (`frame-ancestors 'self' https:`, no `X-Frame-Options`), and the feedback prompt, update popup and service worker stay off it.
- "Verified" badge on tournaments the organizer sent in through `/submit` and a moderator approved, on the list, home table, country pages and the tournament page (with the reason spelled out). Approval is the only way a submission gets published, so the badge needs no new column; scraped rows are never marked.
- `/tournaments` rating filter (`?rating=1450`): shows events a player of that rating can enter, always keeping events with no rating limit. Signed-in players start from their saved rating (#266).
- "Nearest first" button on `/tournaments` sorts the current page by distance from the viewer. The browser location is requested only after the click and stays in the page (no server, analytics, URL or storage); rows without coordinates sort last (#267).
- Private calendar feed of a player's saved tournaments: subscribe from the wishlist page at an unguessable `/api/calendar/wishlist/<token>.ics` URL, with a Regenerate button that kills the old link. Only published tournaments are included, and the token table needs `supabase/migrations/20261126120000_player_calendar_feeds.sql` applied by hand (#268).
- Service worker (`public/sw.js`) so the web manifest gives an installable app, with an offline page. It caches only the app shell and hashed `/_next/static` assets; `/api/*`, Supabase and auth requests and pages always go to the network, and every deploy installs a fresh worker (#261).
- Share button on tournament pages: the native share sheet where the browser has one, otherwise a copied link. The shared link is the canonical tournament URL with no query string or hash.
- Self-serve account deletion: `DELETE /api/player/account` and a "Delete my account" action in player settings remove the player's saved tournaments, rating history, player row and auth user.
- Skip-to-content link, `aria-expanded`/`aria-controls` on the mobile menu, and live-region roles on toasts.
- Per-country social preview image, `POST /api/revalidate` (called after each scrape), and site endpoint docs on the API page.
- Organizer self-submission at `/submit` for tournaments outside Chess-Results.com. Signed-in players send a listing that is stored as `pending` and hidden until a moderator publishes it with `npm run review:submissions` (#238).
- Scraper flags `--unpublish-implausible` (hides published rows with a start date past the limit as `invalid_date`, never deletes) and `--regeocode-centroids` (re-geocodes upcoming rows stuck on a country centroid, skipping country-level answers). Both take `--dry-run`.
- Moderation dashboard at `/admin/submissions`: admins (the existing `admins` table) approve, reject with a reason, or edit-then-approve pending organizer submissions from the browser, with an audit record of who decided and when. Needs `supabase/migrations/20261126120000_submission_review_audit.sql` applied by hand; `npm run review:submissions` keeps working (#263).
- axe accessibility specs (`tests/e2e/a11y.spec.ts`) for the homepage, `/tournaments`, a tournament page, `/country/in`, `/player/login` and `/submit`, in the light and dark theme, failing on serious or critical violations (#283). They found and fixed low-contrast primary buttons, FIDE badges and blue links (new `--primary-solid` and `--primary-text` tokens), bare `.btn` links with the default link colour in dark theme, an underline-less link inside body text, and a map link whose label did not match its visible text.
- Vitest suite (64 tests) run in CI, plus Playwright specs for country pages and calendar feeds.
- Playwright smoke specs for account deletion and tournament submission, run against a mocked Supabase and mocked API routes so they need no secrets and touch no live service (#284).

### Changed
- A scrape now expires only the tournament and country pages whose rows changed, not all 20,000+ tournament pages. The scraper compares each row with the stored copy and writes the changed ids (`--changed-out`); the workflow sends them to `POST /api/revalidate`, which expires those paths. With no list, a malformed one, or more than 3,000 ids, it still expires every page. Cuts ISR writes on Vercel Hobby, which ran over its 200K a month limit. The route also compares the bearer token in constant time.
- `/stats` Monthly traffic section: stat tiles for the latest month with change against the month before, a settings row (bars, line, area or table; visitors, page views or both; monthly or running total) and a table view, replacing the fixed bar chart. The logged numbers moved to `lib/traffic.ts`.
- The dataset export and the player wishlist and dashboard queries only read published tournaments, matching every other read of the table (#239).
- The Content-Security-Policy is enforced (it ran report-only first; no violations across eleven production pages), and framing is blocked with `frame-ancestors 'none'` and `X-Frame-Options: DENY`.
- `/about`, `/contact`, `/feedback`, `/support`, `/legal`, `/legal/privacy`, `/legal/terms`, `/tournaments`, `/updates`, `/docs` and `/docs/[slug]` have their own canonical URL instead of the homepage's.
- Tournament countdowns use the viewer's calendar day and render only in the browser; weeks round down, so 8 days reads "In 1 week".
- Anonymous and signed-in reads of `tournaments` return published rows only (RLS), applied by hand with `supabase/migrations/20261104120000_tournaments_published_rls.sql`.
- `/status`, `/status/detail`, `/api-docs`, `/dataset`, `/stats` and `/player/login` have their own canonical URL and Open Graph text instead of inheriting the homepage's (#237).
- `/tournaments`, `/updates` and `/docs` have their own Open Graph and Twitter title, description and URL instead of inheriting the homepage's (#272).
- Sitemap lists every static page, pages through all upcoming events, and uses real last-modified dates.
- Unknown `/country/<code>` URLs now return a real 404; cached pages refresh every 30 minutes.
- 404 page styling moved to CSS classes; animations respect `prefers-reduced-motion`.
- Status page shows the last successful scrape; architecture docs corrected.
- Two-tone wordmark in the nav, the mobile menu and the footer: "Tourney" in the brand blue, "Radar" in amber. The amber is the `--accent-text` token (`#D97706` on the light surfaces, `#FBBF24` on the dark ones) so it passes the contrast checks. The homepage hero headline follows the same split: "Tournaments," in the brand blue and "Worldwide" in amber. The blue of the name is `--primary` everywhere it is drawn (`#2563EB` on light surfaces, `#3B82F6` on dark ones and the footer), replacing the paler `--primary-text`.

### Fixed
- Indian tournaments are no longer saved on the centre of India. Google answers a venue name it cannot place with the whole country (`types=country`, `partial_match`), and the scraper took that as a hit: 44% of India rows sat on 20.5937, 78.9629, so they never showed in a nearby or city search. Country- and state-level Google answers are now rejected, and the geocoder looks up the whole Chess-Results Location line (venue, street, city, PIN) with a region bias instead of the venue name alone.
- Indian rows get a real `state` (Maharashtra, Tamil Nadu, ...) and `city` (Mumbai, ...) when Google resolves them, so the State filter and a search for "Mumbai" work. Before, `state` was "India" on every row and `city` was the venue name. The home search now also matches `city`. Rows outside India are unchanged.
- The weekly digest lists at most 15 tournaments and links to the country page for the rest. A federation's first full scrape could put hundreds of events in one email.
- Homepage hero map draws every mapped tournament instead of the first 150 by date, and fits its view to the pins so the southern hemisphere is no longer cut off. The "upcoming tournaments, countries, on the map" line is counted from the same rows; the separate country query stopped at 1000 rows and undercounted.
- Countdown no longer shows "In NaN months" for unreadable dates.
- Weekly digest no longer prints subscriber email addresses to the CI log or can write them into `scraper_logs`; the recipient is left out of send errors and any address in error text is redacted before it is logged.
- JSON-LD blocks now escape `<`, so a scraped tournament name containing `</script>` can no longer end the script tag early.
- India and other busy federations were barely scraped. Chess-Results caps a federation listing at 50 rows, newest upload first, so India showed only events already running: a weekly run kept about 47 rows, and 81% of India's stored rows were dated the day they were scraped. When a listing comes back full, the scraper now also reads the "starts in the next 7 days" and "starts in more than 7 days" windows, and splits India's by region id (`bdld1`). A dry run read 341 links and kept 323 rows. A full window with no region filter logs a warning instead of failing silently.
- The in-batch dedup dropped separate age-group, gender, section and time-control uploads of one event as copies of each other (115 of those 323 rows). It now keeps them apart by reading names (`Under 11`, `Girls`, `Group B`, `9th to 12th`, `Rapid`, `Blitz`) and by comparing time control, round count and rating limits when both listings state them. The same pass over those rows now drops 13, all identical-name copies. The stored-row pass shares the scoring, so it stops listing such sections for review.
- `/country/<code>` and the country calendar feed list up to 500 upcoming events (were 100 and 200), so India's list is not cut off after the first few weeks.

### Removed
- PostHog: the browser SDK, the `/ingest` proxy, the server-side person delete and its two environment variables. Events now go to Umami only, and account deletion no longer depends on a third-party call.
- Unused default Next.js SVGs and the static `robots.txt` (served by `app/robots.ts`).

## [3.0.0] - 2026-08-30

Site revamp: rebuilt layout, a new homepage hero, an updates/changelog page, a
docs knowledge base, and richer onboarding.

### Added
- New homepage hero: compact grid-textured section, single-row CTAs, a
  non-interactive live map preview card linking down to the Tournament
  Explorer ([#152](https://github.com/AnayDhawan/tourneyradar/issues/152)).
- Nav and footer rebuilt structurally after Pepiros's SiteHeader/SiteFooter:
  theme-aware sticky nav (brand | links | utilities), Docs and About as
  hover/click dropdowns, Log In/Sign Up for signed-out visitors, a
  four-column footer with a brand+CTA block ([#151](https://github.com/AnayDhawan/tourneyradar/issues/151)).
- Homepage marketing sections after the Tournament Explorer: a "Why
  TourneyRadar" band, a feature card grid, and a closing CTA band
  ([#153](https://github.com/AnayDhawan/tourneyradar/issues/153)).
- `/updates`: parses the real `CHANGELOG.md` into release cards, plus a
  "what's new" popup that nudges returning visitors once per new version
  ([#154](https://github.com/AnayDhawan/tourneyradar/issues/154)).
- `/docs`: a knowledge base with maintainer-written guides (FIDE
  registration, how TR helps you register, finding a tournament near you,
  how TR's data works, wishlist + digest, for organizers, understanding FIDE
  ratings) and player-contributed docs, capped at 2 published per player per
  week, enforced at the database level
  ([#155](https://github.com/AnayDhawan/tourneyradar/issues/155)).
- Onboarding: a new first step capturing self-reported role, referral
  source, and intended use, ahead of the existing location/categories/digest
  steps ([#156](https://github.com/AnayDhawan/tourneyradar/issues/156)).

- ICS calendar export on tournament detail pages ([#20](https://github.com/AnayDhawan/tourneyradar/issues/20)).
- Playwright E2E test harness + CI workflow ([#17](https://github.com/AnayDhawan/tourneyradar/issues/17)).
- Shared `queryTournaments()` helper with real pagination (Previous/Next, page counts) and
  server-driven search on the tournaments page ([#56](https://github.com/AnayDhawan/tourneyradar/issues/56)).
- Accessibility: `aria-label`s and `aria-live` result counts on both search boxes
  ([#61](https://github.com/AnayDhawan/tourneyradar/issues/61)).
- PostHog analytics via a reverse proxy (`/ingest`) to dodge adblockers, with
  identify/reset wired to Supabase auth state changes so sessions don't bleed across
  users on shared devices.
- `supabase/migrations/`: first tracked migration, adding `current_player_id()` and RLS
  policies for `players` ([#54](https://github.com/AnayDhawan/tourneyradar/issues/54)).
  Nothing in the schema was version-controlled before this.
- CI: secret-scan step fails the build on a committed Supabase project URL or JWT.
- CI: `tsc --noEmit` typecheck step, previously only caught by the Vercel preview build
  and not run at all on Dependabot PRs.
- README contributors section: auto-updating avatar grid from the GitHub contributors
  graph, replacing nothing (there was no prior list).
- Animated demo GIF referenced in the README.
- Account icon in the nav (desktop top-right, mobile drawer bottom) linking to the
  wishlist when a player is signed in; hero "Sign up, it's Free!" CTA hides once
  they're signed in.
- Dedicated `/feedback` page (centered card, star rating, GitHub-star nudge on thanks)
  replacing the inline corner-popup form; the popup is now a teaser that routes there,
  and the footer gets a permanent Feedback link. Both fire a `feedback_button_click`
  event (Umami + PostHog) tagged by source.
- In-app `/api-docs` page documenting the public `tourneyradar-api` (`/v1/*`)
  endpoints, quick-start code samples (JS/curl/Python), and response shapes, linked
  from nav, mobile drawer, and footer.

### Fixed
- `/api/tournaments` `limit` param clamped to `[1, 200]` instead of silently accepting
  NaN, negative, or huge values; tournaments page no longer fetches all rows unbounded
  ([#56](https://github.com/AnayDhawan/tourneyradar/issues/56)).
- `/api/tournaments`: bad `limit`/`page` values now rejected with 400 instead of
  silently falling back to defaults. Home page map no longer silently drops markers
  past row 1000 (a bare `.limit(1000)` against a 1600+ row dataset); replaced with a
  paginated fetch that walks the full result set
  ([#56](https://github.com/AnayDhawan/tourneyradar/issues/56)).
- `/api/wishlist`: GET/POST/DELETE trusted a client-supplied `player_id`, letting any
  caller read, add to, or delete another player's wishlist; now resolved from the
  authenticated session, with a 401 for anonymous callers
  ([#54](https://github.com/AnayDhawan/tourneyradar/issues/54)).
- Four pages built their own inline Supabase client with a committed project URL and
  anon key as a fallback; all now import the shared client, which throws on missing
  env vars instead of silently using the baked-in credential. The exposed anon key
  still needs rotating in the Supabase dashboard
  ([#52](https://github.com/AnayDhawan/tourneyradar/issues/52)).
- Home page's live search-result announcement only ever reported pagination state; now
  leads with the match count and echoes the search term, with distinct phrasing for
  zero results ([#61](https://github.com/AnayDhawan/tourneyradar/issues/61)).
- Scraper: Europe region split into europe-west/europe-east; merge job now resilient to
  partial matrix failures.
- Scraper failures now logged to `scraper_logs` instead of being silently swallowed.
- Mobile nav drawer duplication and hamburger icon stroke color
  ([#25](https://github.com/AnayDhawan/tourneyradar/issues/25)).
- `AuthContext.tsx` console.error scope corrected; stray console.log removed from
  `lib/geocoding.ts`.
- Supabase client lazy-initialized in the cron route (was breaking the Vercel build).
- E2E CI: Supabase env vars/secrets passed properly instead of hardcoded in the workflow.
- `prize_distribution`/`schedule` fields properly typed, replacing `any`.

### Changed
- Nav account icon is now a small dropdown (Wishlist, Sign out) instead of a
  bare link straight to the wishlist.
- Homepage nav and hero rebuilt: slim fixed nav, 3-mode theme toggle, signup CTA in
  place of the old login link, and a rebuilt mobile view (nav drawer, tournament
  table, drawer CTA).
- CI: e2e skipped on Dependabot PRs, which don't have access to the required secrets.
- Routine dependency bumps (Next.js, React, React DOM, TanStack Query, ESLint config,
  Playwright, Firebase, @next/third-parties, @supabase/supabase-js, Tailwind PostCSS).
- README Next.js badge bumped to 16.

## [2.0.0] - 2026-05-12

Public relaunch: OSS governance, a working scraper pipeline, and a cleaned-up README/API
reference.

### Added
- GitHub Actions scraper cron, running every 6 hours.
- Weekly and monthly analytics.
- Full OSS governance setup: LICENSE, CONTRIBUTING, CI/CD workflows, issue/PR templates.

### Fixed
- Scraper parallelized into 4 regional matrix jobs to fix a 30-minute job timeout.
- Scraper scope reduced and moved to a weekly schedule after cron debugging.
- Restored 140 federation codes, capped scraping at 20 tournaments per country.
- Chart x-axis labels readable across all date ranges.

### Changed
- README and CONTRIBUTING rewritten; API reference and demo GIF placeholder added.

[3.0.0]: https://github.com/AnayDhawan/tourneyradar/releases/tag/v3.0.0
[2.0.0]: https://github.com/AnayDhawan/tourneyradar/releases/tag/v2.0.0
