// The person in charge with the assisting staff beside them, e.g. "Ben (with Aisha, Chong)".
export function picLine(senior: string | null | undefined, assisting: readonly string[], none = "—"): string {
  const helpers = [...new Set(assisting)].filter((name) => name !== senior).sort();
  if (!senior) return helpers.length > 0 ? `${none} (with ${helpers.join(", ")})` : none;
  return helpers.length > 0 ? `${senior} (with ${helpers.join(", ")})` : senior;
}
