// Company names that differ only by case, punctuation or the Malaysian company suffix
// ("Sdn. Bhd.", "SDN BHD", "Berhad") are likely to be the same company entered twice.
const SUFFIXES = /\b(sdn\.?\s*bhd\.?|sendirian berhad|berhad|bhd\.?|plt|pte\.?\s*ltd\.?|limited|ltd\.?|enterprise|trading)\b/g;

export function normaliseCompanyName(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(SUFFIXES, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Groups of two or more names that normalise to the same text. Empty normalised names are ignored.
export function possibleDuplicates<T extends { id: string; name: string }>(companies: readonly T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const company of companies) {
    const key = normaliseCompanyName(company.name);
    if (!key) continue;
    groups.set(key, [...(groups.get(key) ?? []), company]);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}
