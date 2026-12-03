import { test, expect } from "@playwright/test";
import { signInFakePlayer, supabaseUrl } from "./support/mock-supabase";

// The "approve" half of the owner smoke test (issue #284). Approval became a browser
// step with the moderation dashboard (#263): /admin/submissions lists the queue from
// GET /api/admin/submissions and decides each one with POST /api/admin/submissions/<id>.
// Both routes are intercepted here, so no row is written and no admin check runs; the
// server side of approval (admin check, the published row, the audit record) is covered
// by lib/moderation*.test.ts and app/api/admin/submissions/[id]/route.test.ts. Approving
// a real submission against the live project stays an owner step.

const url = supabaseUrl();

const SUBMISSION = {
  id: "11111111-0000-4000-8000-000000000001",
  name: "Smoke Test Open",
  date: "2027-03-14",
  end_date: "2027-03-16",
  city: "Pune",
  country: "India",
  country_code: "IN",
  category: "Rapid",
  fide_rated: true,
  external_link: "https://example.com/smoke-test-open",
  created_at: new Date().toISOString(),
  submitter: { name: "Smoke Test Player", email: "smoke-test@example.com" },
};

test.describe("approve a submitted tournament", () => {
  test.skip(!url, "needs NEXT_PUBLIC_SUPABASE_URL (any value; Supabase is mocked)");

  async function openQueue(page: import("@playwright/test").Page) {
    const { session } = await signInFakePlayer(page, url!);
    const decisions: { authorization: string | undefined; body: unknown }[] = [];

    await page.route("**/api/admin/submissions", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ submissions: [SUBMISSION] }) })
    );
    await page.route(`**/api/admin/submissions/${SUBMISSION.id}`, async (route) => {
      const request = route.request();
      decisions.push({ authorization: request.headers()["authorization"], body: request.postDataJSON() });
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
    });

    await page.goto("/admin/submissions");
    await expect(page.getByRole("heading", { name: SUBMISSION.name })).toBeVisible({ timeout: 15_000 });
    return { session, decisions };
  }

  test("an admin approves a submission and it leaves the queue", async ({ page }) => {
    test.slow();
    const { session, decisions } = await openQueue(page);

    await page.getByRole("button", { name: "Approve", exact: true }).click();

    await expect(page.getByText("No submissions are waiting for review.")).toBeVisible();
    expect(decisions).toHaveLength(1);
    expect(decisions[0].authorization).toBe(`Bearer ${session.accessToken}`);
    expect(decisions[0].body).toEqual({ action: "approve" });
  });

  test("a rejection needs a reason and sends it", async ({ page }) => {
    test.slow();
    const { decisions } = await openQueue(page);

    await page.getByRole("button", { name: "Reject", exact: true }).click();
    const confirm = page.getByRole("button", { name: "Reject", exact: true });
    await expect(confirm).toBeDisabled();

    await page.getByLabel("Reason (required, kept in the audit record)").fill("Duplicate of a scraped event");
    await confirm.click();

    await expect(page.getByText("No submissions are waiting for review.")).toBeVisible();
    expect(decisions).toHaveLength(1);
    expect(decisions[0].body).toEqual({ action: "reject", reason: "Duplicate of a scraped event" });
  });
});
