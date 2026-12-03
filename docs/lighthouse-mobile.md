# Lighthouse, mobile

Issue #286. Lighthouse 12, default mobile settings (Moto G Power emulation, slow 4G, 4x CPU
slowdown), categories performance, accessibility, best practices and SEO. Runs are against
`tourneyradar.vercel.app`, the same production deployment as `www.tourneyradar.com`, because
the network the runs were made from intercepts TLS for tourneyradar.com. One run per page, so
expect a few points of noise.

## Before (2026-12-03, production at 20ac65c)

| Page | Performance | Accessibility | Best practices | SEO | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|---|
| `/` | 44 | 100 | 93 | 100 | 1.8 s | 6.7 s | 2,030 ms | 0.032 |
| `/tournaments` | 61 | 98 | 100 | 100 | 1.0 s | 4.7 s | 1,040 ms | 0 |
| `/tournaments/cr_1551275` | 83 | 98 | 100 | 100 | 1.0 s | 3.8 s | 280 ms | 0 |

## The two largest findings

1. **Main-thread work and bytes that every page pays for the homepage.** Total blocking time
   is the heaviest-weighted failing audit on all three pages. Two causes sit outside the page
   itself:
   - The logo, footer and breadcrumb "Home" links prefetched the homepage's data as soon as
     they scrolled into view. That payload carries every tournament on the map (an 80 KB
     transfer, about 570 KB to parse), so `/tournaments` and every tournament page downloaded
     and parsed it on load. Those links no longer prefetch.
   - `favicon.svg` is 117 KB (an embedded raster). Browsers that support SVG icons chose it
     over the 6 KB PNG. It is no longer linked; `favicon.ico` and `favicon-96x96.png` stay.
2. **Connections opened late (`uses-rel-preconnect`, about 300 ms on every page).** The
   browser only connected to Supabase when the auth client first called it, and to the
   OpenStreetMap tile hosts when the homepage map mounted. The root layout now preconnects to
   the Supabase origin, and the homepage to the three tile hosts.

Left for later: the homepage hydrates its full tournament list in the browser, which is most of
its remaining blocking time (the React runtime chunk runs for about 3.5 s on the emulated CPU).
Sending the map a slimmer row would cut it; that changes the homepage filters, so it is its own
piece of work.

## After

Filled in after the fixes deploy.
