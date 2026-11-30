import { describe, expect, it } from "vitest";

import robots, { BLOCKED_CRAWLERS } from "@/app/robots";

type Rule = { userAgent?: string | string[]; allow?: string | string[]; disallow?: string | string[] };

function rules(): Rule[] {
  const value = robots().rules;
  return Array.isArray(value) ? value : [value];
}

function agents(rule: Rule): string[] {
  return Array.isArray(rule.userAgent) ? rule.userAgent : rule.userAgent ? [rule.userAgent] : [];
}

describe("robots", () => {
  it("blocks the SEO-tool crawlers from the whole site", () => {
    const rule = rules().find((r) => agents(r).includes("AhrefsBot"));
    expect(rule?.disallow).toBe("/");
    for (const bot of BLOCKED_CRAWLERS) {
      expect(agents(rule as Rule)).toContain(bot);
    }
  });

  it("never blocks search engines or AI search bots from the tournament pages", () => {
    const searchBots = ["Googlebot", "Bingbot", "GPTBot", "ChatGPT-User", "PerplexityBot", "ClaudeBot"];
    for (const bot of searchBots) {
      expect(BLOCKED_CRAWLERS).not.toContain(bot);
    }
    const generic = rules().find((r) => agents(r).includes("*"));
    const disallowed = ([] as string[]).concat(generic?.disallow ?? []);
    expect(disallowed).not.toContain("/");
    expect(disallowed).not.toContain("/tournaments/");
  });

  it("keeps crawlers out of the search and rating views of the list", () => {
    const generic = rules().find((r) => agents(r).includes("*"));
    const disallowed = ([] as string[]).concat(generic?.disallow ?? []);
    expect(disallowed).toEqual(expect.arrayContaining(["/*?q=", "/*&q=", "/*?rating=", "/*&rating="]));
  });

  it("still points at the sitemap", () => {
    expect(robots().sitemap).toBe("https://www.tourneyradar.com/sitemap.xml");
  });
});
