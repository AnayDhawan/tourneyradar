import type { NextConfig } from "next";

// Umami is proxied because a blocked analytics
// request is indistinguishable from a visitor who never engaged, so the numbers
// quietly under-report rather than visibly break.
//
// The two upstreams are deliberately different hosts. The tracker resolves its
// collect endpoint as `${data-host-url || "https://gateway.umami.is"}/api/send`,
// so proxying only cloud.umami.is would serve the script from our own origin
// while its events still went straight out to gateway.umami.is. Both are on the
// standard blocklists. app/layout.tsx passes data-host-url="/relay" to point the
// second half at the rewrite below.
//
// The prefix is /relay, not /stats: /stats is already a public page in this app,
// and /stats/ is exactly the kind of path segment the generic blocklist rules
// match on, which would have reintroduced the problem this proxy exists to fix.
const umamiScriptHost = process.env.UMAMI_SCRIPT_HOST ?? "https://cloud.umami.is";
const umamiGatewayHost = process.env.UMAMI_GATEWAY_HOST ?? "https://gateway.umami.is";

// Content-Security-Policy, enforced. It ran report-only first; on 2026-11-04 a
// Playwright pass over /, a tournament page, a country page, /stats, /about,
// /tournaments, /dataset, /api-docs, /docs, /support and /player/login recorded no
// violations (map tiles loaded), so the header was switched to enforcing.
//
// frame-ancestors 'none' and X-Frame-Options: DENY stop other sites from framing
// the app (clickjacking). The one exception is /embed, the tournament-finder widget
// other sites put in an <iframe> (app/widget documents it): it allows this site and
// any https ancestor and gets no X-Frame-Options. It is a read-only list whose links open in
// a new tab, so there is nothing on it to trick a visitor into clicking.
//
// Origins in use: Supabase (REST and realtime), OpenStreetMap tiles for the map, and
// Google Analytics when NEXT_PUBLIC_GA_ID is set. Umami and Vercel Analytics both
// go through same-origin paths (/relay, /_vercel), so they need no entry.
// 'unsafe-inline' is needed for the inline theme script and the JSON-LD blocks in the
// layout; a nonce would remove it but forces every page to render dynamically.
function supabaseOrigins(): string[] {
  try {
    const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
    return [url.origin, `${url.protocol === "https:" ? "wss:" : "ws:"}//${url.host}`];
  } catch {
    return [];
  }
}

function contentSecurityPolicy(frameAncestors: string[] = ["'none'"]): string {
  const analytics = process.env.NEXT_PUBLIC_GA_ID !== undefined && process.env.NEXT_PUBLIC_GA_ID !== "";
  const dev = process.env.NODE_ENV !== "production";

  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": [
      "'self'",
      "'unsafe-inline'",
      ...(dev ? ["'unsafe-eval'"] : []),
      ...(analytics ? ["https://www.googletagmanager.com"] : []),
    ],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": [
      "'self'",
      "data:",
      "blob:",
      "https://*.tile.openstreetmap.org",
      ...(analytics ? ["https://www.google-analytics.com", "https://www.googletagmanager.com"] : []),
    ],
    "font-src": ["'self'", "data:"],
    "connect-src": [
      "'self'",
      ...supabaseOrigins(),
      ...(analytics
        ? ["https://*.google-analytics.com", "https://*.analytics.google.com", "https://www.googletagmanager.com"]
        : []),
    ],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": frameAncestors,
  };

  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

// Identifies this build to the service worker (components/ServiceWorkerRegister.tsx
// puts it in the worker's URL, so each deploy installs a fresh worker and shell
// cache). Vercel's commit SHA is stable per deploy; elsewhere fall back to the
// build time, which still differs for every build. Inlined at build time.
const buildId = process.env.VERCEL_GIT_COMMIT_SHA ?? String(Date.now());

const nextConfig: NextConfig = {
  reactCompiler: true,
  env: { NEXT_PUBLIC_BUILD_ID: buildId },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=()" },
          { key: "Content-Security-Policy", value: contentSecurityPolicy() },
        ],
      },
      // Every path but /embed. A later rule cannot remove a header, so the widget is left out here instead.
      {
        source: "/((?!embed$|embed/).*)",
        headers: [{ key: "X-Frame-Options", value: "DENY" }],
      },
      // Later rules win for the same key, so this replaces the CSP above for the widget only.
      {
        source: "/embed",
        headers: [{ key: "Content-Security-Policy", value: contentSecurityPolicy(["'self'", "https:"]) }],
      },
    ];
  },
  async rewrites() {
    return [
      { source: "/relay/script.js", destination: `${umamiScriptHost}/script.js` },
      { source: "/relay/api/send", destination: `${umamiGatewayHost}/api/send` },
    ];
  },
  skipTrailingSlashRedirect: true,
};

export default nextConfig;
