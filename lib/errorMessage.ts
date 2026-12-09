/** The `message` of a caught value. Supabase can throw plain objects, so `instanceof Error` is not enough. */
export function errorMessage(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("message" in error)) return undefined;
  return typeof error.message === "string" ? error.message : undefined;
}
