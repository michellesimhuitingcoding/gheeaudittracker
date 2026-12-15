import type { TimesheetCategory } from "@/generated/prisma/enums";

export const FREQUENT_LIMIT = 6;

type Past = { category: TimesheetCategory; note: string | null; createdAt: Date };

// A person's most repeated notes per category: grouped ignoring case and spacing,
// most used first, ties broken by the most recently used. Shown with the latest wording.
export function frequentNotes(entries: Past[], limit = FREQUENT_LIMIT): Partial<Record<TimesheetCategory, string[]>> {
  const groups = new Map<string, { category: TimesheetCategory; text: string; count: number; latest: number }>();
  for (const entry of entries) {
    const text = entry.note?.trim().replace(/\s+/g, " ");
    if (!text) continue;
    const key = `${entry.category}\u0000${text.toLowerCase()}`;
    const time = entry.createdAt.getTime();
    const group = groups.get(key);
    if (!group) groups.set(key, { category: entry.category, text, count: 1, latest: time });
    else {
      group.count += 1;
      if (time >= group.latest) {
        group.latest = time;
        group.text = text;
      }
    }
  }
  const result: Partial<Record<TimesheetCategory, string[]>> = {};
  const ordered = [...groups.values()].sort((a, b) => b.count - a.count || b.latest - a.latest);
  for (const group of ordered) {
    const list = (result[group.category] ??= []);
    if (list.length < limit) list.push(group.text);
  }
  return result;
}
