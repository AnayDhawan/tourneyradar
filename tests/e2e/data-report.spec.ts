import { test, expect } from "@playwright/test";
import { supabaseUrl } from "./support/mock-supabase";

// "Report wrong info" (#270), signed out: the form on /feedback?type=data sends one
// insert to public.feedback carrying the tournament id and no rating. Supabase is
// answered here, so nothing reaches a real project.

const url = supabaseUrl();

test.describe("report wrong info on a tournament", () => {
  test.skip(!url, "needs NEXT_PUBLIC_SUPABASE_URL (any value; Supabase is mocked)");

  test("a signed-out visitor's report is sent with the tournament id", async ({ page }) => {
    test.slow();
    const inserts: unknown[] = [];
    await page.route("**/rest/v1/**", async (route) => {
      const request = route.request();
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } });
      if (request.method() === "POST" && new URL(request.url()).pathname.endsWith("/feedback")) inserts.push(request.postDataJSON());
      return route.fulfill({ status: 201, headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: "[]" });
    });

    await page.goto("/feedback?type=data&tournament=cr_12345&from=%2Ftournaments%2Fcr_12345");
    await expect(page.getByRole("heading", { name: "Report wrong info" })).toBeVisible({ timeout: 15_000 });

    const send = page.getByRole("button", { name: "Send report" });
    await expect(send).toBeDisabled();
    await page.getByLabel("What is wrong").fill("The start date is 14 March, not 12 March.");
    await send.click();

    await expect(page.getByRole("heading", { name: "Thanks, report sent" })).toBeVisible();
    expect(inserts).toEqual([
      {
        player_id: null,
        kind: "data_problem",
        tournament_id: "cr_12345",
        rating: null,
        comment: "The start date is 14 March, not 12 March.",
        page_url: "/tournaments/cr_12345",
      },
    ]);
  });
});
