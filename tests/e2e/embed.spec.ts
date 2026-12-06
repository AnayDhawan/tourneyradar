import { test, expect, type Page } from "@playwright/test";

test.use({ baseURL: "http://localhost:3000" });

const FIXTURE_TOURNAMENTS = [
  {
    id: "cr_ie_1",
    name: "Dublin Easter Open",
    date: "2026-12-20",
    end_date: "2026-12-22",
    city: "Dublin",
    country: "Ireland",
    country_code: "IE",
    category: "Classical",
    fide_rated: true,
  },
  {
    id: "cr_ie_2",
    name: "Cork Rapid Championship",
    date: "2026-12-27",
    end_date: null,
    city: "Cork",
    country: "Ireland",
    country_code: "IE",
    category: "Rapid",
    fide_rated: true,
  },
  {
    id: "cr_ie_3",
    name: "Galway Blitz Open",
    date: "2027-01-04",
    end_date: null,
    city: "Galway",
    country: "Ireland",
    country_code: "IE",
    category: "Blitz",
    fide_rated: false,
  },
  {
    id: "cr_ie_4",
    name: "Limerick New Year Congress",
    date: "2027-01-10",
    end_date: "2027-01-12",
    city: "Limerick",
    country: "Ireland",
    country_code: "IE",
    category: "Classical",
    fide_rated: true,
  },
  {
    id: "cr_in_1",
    name: "Chennai Open 2027",
    date: "2027-01-15",
    end_date: "2027-01-21",
    city: "Chennai",
    country: "India",
    country_code: "IN",
    category: "Classical",
    fide_rated: true,
  },
];

async function mockTournamentsRest(page: Page) {
  await page.route("**/rest/v1/tournaments*", async (route) => {
    const reqUrl = new URL(route.request().url());
    const countryParam = reqUrl.searchParams.get("country_code");
    const limitParam = reqUrl.searchParams.get("limit");

    let rows = [...FIXTURE_TOURNAMENTS];
    if (countryParam?.startsWith("eq.")) {
      const code = countryParam.slice(3).toUpperCase();
      rows = rows.filter((row) => row.country_code === code);
    }
    if (limitParam) {
      const limit = Number(limitParam);
      if (Number.isFinite(limit) && limit > 0) {
        rows = rows.slice(0, limit);
      }
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(rows),
    });
  });
}

test.describe("/embed and /widget", () => {
  test("/embed renders a tournament list and links to the full site", async ({ page }) => {
    await mockTournamentsRest(page);
    const res = await page.goto("/embed");
    expect(res?.status()).toBe(200);

    const rows = page.locator("ul.embed-list a.embed-row");
    await expect(rows).toHaveCount(FIXTURE_TOURNAMENTS.length);
    await expect(page.locator("a.embed-brand")).toHaveAttribute("href", "/");
    await expect(page.locator("a.embed-more")).toHaveAttribute("href", "/tournaments");
  });

  test("/embed?country=IE&limit=3 shows at most 3 rows, all in Ireland", async ({ page }) => {
    await mockTournamentsRest(page);
    await page.goto("/embed?country=IE&limit=3");

    await expect(page.locator(".embed-title")).toHaveText("Upcoming chess tournaments in Ireland");
    const rows = page.locator("ul.embed-list a.embed-row");
    await expect(rows.first()).toBeVisible();
    const count = await rows.count();
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThanOrEqual(3);

    for (let i = 0; i < count; i++) {
      await expect(rows.nth(i)).toContainText("Ireland");
    }
    await expect(page.locator("a.embed-more")).toHaveAttribute("href", "/country/ie");
  });

  test("/embed?theme=dark and ?theme=light set the matching data-theme attribute", async ({ page }) => {
    await mockTournamentsRest(page);

    await page.goto("/embed?theme=dark");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

    await page.goto("/embed?theme=light");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  });

  test("/embed allows cross-origin framing while / enforces X-Frame-Options: DENY", async ({ request }) => {
    const embedRes = await request.get("/embed");
    expect(embedRes.status()).toBe(200);
    const embedHeaders = embedRes.headers();
    expect(embedHeaders["content-security-policy"]).toContain("frame-ancestors 'self' https:");
    expect(embedHeaders["x-frame-options"]).toBeUndefined();

    const homeRes = await request.get("/");
    expect(homeRes.status()).toBe(200);
    const homeHeaders = homeRes.headers();
    expect(homeHeaders["x-frame-options"]).toBe("DENY");
    expect(homeHeaders["content-security-policy"]).toContain("frame-ancestors 'none'");
  });

  test("/widget loads and renders the iframe embed snippet", async ({ page }) => {
    await mockTournamentsRest(page);
    const res = await page.goto("/widget");
    expect(res?.status()).toBe(200);

    await expect(page.locator("h1")).toContainText("Tournament widget");
    const snippetCode = page.locator("pre.code-block code");
    await expect(snippetCode).toContainText("<iframe");
    await expect(snippetCode).toContainText("/embed?");
    await expect(page.locator('iframe[title="Widget preview"]')).toBeVisible();
  });
});
