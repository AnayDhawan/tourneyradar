import { NextRequest, NextResponse } from "next/server";

const COUNTRY_PATH = /^\/country\/([^/]+)\/?$/;

/**
 * Upper-case country URLs (/country/IN) redirect to the lower-case form. Only the
 * lower-case pages are built, so this keeps old links working without keeping a
 * second copy of every country page in the ISR cache. Returns null when the path
 * needs no redirect.
 */
export function lowerCaseCountryRedirect(request: NextRequest): NextResponse | null {
  const match = COUNTRY_PATH.exec(request.nextUrl.pathname);
  if (!match || match[1] === match[1].toLowerCase()) return null;

  const url = request.nextUrl.clone();
  url.pathname = `/country/${match[1].toLowerCase()}`;
  return NextResponse.redirect(url, 308);
}

// Sets a short-lived, readable cookie with the viewer's country, sourced
// from Vercel's edge geo header (x-vercel-ip-country -- ISO 3166-1 alpha-2,
// absent in local dev and on non-Vercel hosts). Deliberately a cookie set
// here rather than a header read in app/page.tsx's server component: reading
// request-specific data there would force the whole homepage out of static
// rendering. A cookie read client-side in HomePageClient.tsx keeps the page
// itself cacheable and only needs a one-time client read on mount.
export function middleware(request: NextRequest) {
  const redirect = lowerCaseCountryRedirect(request);
  if (redirect) return redirect;

  const response = NextResponse.next();

  if (request.nextUrl.pathname === "/") {
    const country = request.headers.get("x-vercel-ip-country");
    if (country) {
      response.cookies.set("tr_geo_country", country, {
        maxAge: 60 * 60 * 24, // 1 day, re-set on the next visit regardless
        path: "/",
        sameSite: "lax",
      });
    }
  }

  return response;
}

export const config = {
  matcher: ["/", "/country/:code"],
};
