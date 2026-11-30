import { describe, expect, it } from "vitest";

import {
  MAX_CACHED_LIST_PAGE,
  isCacheableList,
  isFilteredList,
  parseListPage,
} from "@/lib/tournaments-list";

describe("parseListPage", () => {
  it("returns a positive whole number as is", () => {
    expect(parseListPage("3")).toBe(3);
  });

  it("falls back to page 1 for missing, zero, negative or junk input", () => {
    expect(parseListPage(undefined)).toBe(1);
    expect(parseListPage("")).toBe(1);
    expect(parseListPage("0")).toBe(1);
    expect(parseListPage("-4")).toBe(1);
    expect(parseListPage("abc")).toBe(1);
  });
});

describe("isFilteredList", () => {
  it("is false for the plain list", () => {
    expect(isFilteredList({ q: "", ratingPresent: false })).toBe(false);
  });

  it("treats whitespace-only search as no search", () => {
    expect(isFilteredList({ q: "   ", ratingPresent: false })).toBe(false);
  });

  it("is true for a search term or any rating parameter", () => {
    expect(isFilteredList({ q: "india", ratingPresent: false })).toBe(true);
    expect(isFilteredList({ q: "", ratingPresent: true })).toBe(true);
  });
});

describe("isCacheableList", () => {
  it("caches the plain list up to the page limit", () => {
    expect(isCacheableList({ page: 1, q: "", ratingPresent: false })).toBe(true);
    expect(isCacheableList({ page: MAX_CACHED_LIST_PAGE, q: "", ratingPresent: false })).toBe(true);
  });

  it("does not cache pages beyond the limit", () => {
    expect(isCacheableList({ page: MAX_CACHED_LIST_PAGE + 1, q: "", ratingPresent: false })).toBe(false);
  });

  it("never caches a search or rating view, so unique URLs cannot mint cache entries", () => {
    expect(isCacheableList({ page: 1, q: "paris open", ratingPresent: false })).toBe(false);
    expect(isCacheableList({ page: 1, q: "", ratingPresent: true })).toBe(false);
  });
});
