import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { lowerCaseCountryRedirect, middleware } from "@/middleware";

const req = (path: string) => new NextRequest(`https://www.tourneyradar.com${path}`);

describe("lowerCaseCountryRedirect", () => {
  it("redirects an upper-case country URL to lower case with a 308", () => {
    const res = lowerCaseCountryRedirect(req("/country/IN"));
    expect(res?.status).toBe(308);
    expect(res?.headers.get("location")).toBe("https://www.tourneyradar.com/country/in");
  });

  it("redirects mixed case and keeps the query string", () => {
    const res = lowerCaseCountryRedirect(req("/country/Fr?utm_source=x"));
    expect(res?.headers.get("location")).toBe("https://www.tourneyradar.com/country/fr?utm_source=x");
  });

  it("leaves lower-case country URLs alone, so there is no redirect loop", () => {
    expect(lowerCaseCountryRedirect(req("/country/in"))).toBeNull();
  });

  it("ignores other paths", () => {
    expect(lowerCaseCountryRedirect(req("/tournaments/CR_123"))).toBeNull();
    expect(lowerCaseCountryRedirect(req("/country/IN/extra"))).toBeNull();
  });
});

describe("middleware", () => {
  it("redirects upper-case country URLs", () => {
    expect(middleware(req("/country/DE")).status).toBe(308);
  });

  it("sets the geo cookie on the home page only", () => {
    const withGeo = (path: string) =>
      new NextRequest(`https://www.tourneyradar.com${path}`, { headers: { "x-vercel-ip-country": "IN" } });
    expect(middleware(withGeo("/")).cookies.get("tr_geo_country")?.value).toBe("IN");
    expect(middleware(withGeo("/country/in")).cookies.get("tr_geo_country")).toBeUndefined();
  });
});
