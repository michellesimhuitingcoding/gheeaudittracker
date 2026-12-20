import type { Prisma } from "@/generated/prisma/client";
import { managedBy } from "@/lib/clients/manager-of";
import { EntityType, PaymentStatus, Service } from "@/generated/prisma/enums";

// The Manager filter's value for companies that have none.
export const NO_MANAGER = "none";

// Which clients by life-cycle: everything is listed until a filter is chosen.
export const CLIENT_STATES = ["all", "active", "dormant", "backlog", "inactive", "strike-off", "winding-up", "removed"] as const;
export type ClientState = (typeof CLIENT_STATES)[number];

export const CLIENT_STATE_LABELS: Record<ClientState, string> = {
  active: "Active",
  dormant: "Dormant",
  backlog: "Backlog",
  inactive: "Change of auditor",
  "strike-off": "Strike off",
  "winding-up": "Winding up",
  removed: "Removed",
  all: "All statuses",
};

export type ClientListSearch = {
  q?: string;
  entityType?: EntityType;
  // The service tab: only clients who have this service.
  service?: Service;
  state: ClientState;
  payment?: PaymentStatus;
  managerId?: string;
  partnerId?: string;
  // Clients this person is in charge of or assists on.
  picId?: string;
  // Who brought the client in.
  ownerId?: string;
  // Accounting year end month, "1" to "12".
  fyeMonth?: string;
  // Only names starting with this letter ("#" for the rest).
  letter?: string;
};

type RawSearch = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function oneOf<T extends string>(options: Record<string, T> | readonly T[], value: string | undefined): T | undefined {
  const allowed: readonly string[] = Array.isArray(options) ? options : Object.values(options);
  return value && allowed.includes(value) ? (value as T) : undefined;
}

function id(value: string | string[] | undefined): string | undefined {
  const text = first(value)?.trim().slice(0, 40);
  return text || undefined;
}

const FYE_MONTHS = Array.from({ length: 12 }, (_, index) => String(index + 1));

// Reads the list's URL parameters, ignoring anything unexpected.
export function parseClientListSearch(raw: RawSearch): ClientListSearch {
  const q = first(raw.q)?.trim().slice(0, 100);
  return {
    q: q || undefined,
    entityType: oneOf(EntityType, first(raw.entityType)),
    service: oneOf(Service, first(raw.service)),
    state: oneOf(CLIENT_STATES, first(raw.state)) ?? "all",
    payment: oneOf(PaymentStatus, first(raw.payment)),
    managerId: id(raw.managerId),
    partnerId: id(raw.partnerId),
    picId: id(raw.picId),
    ownerId: id(raw.ownerId),
    fyeMonth: oneOf(FYE_MONTHS, first(raw.fyeMonth)),
    letter: oneOf(JUMP_LETTERS, first(raw.letter)),
  };
}

const STATE_WHERE: Record<ClientState, Prisma.ClientWhereInput | null> = {
  // Dormant companies still file, so they stay in the usual view (shaded).
  active: { status: "ACTIVE", closureCase: { isNot: { withdrawnAt: null } } },
  dormant: { dormant: true },
  // Which years are behind is worked out from the jobs, so the page narrows this one further.
  backlog: { closureCase: { isNot: { withdrawnAt: null } } },
  inactive: { status: "INACTIVE" },
  "strike-off": { closureCase: { is: { type: "STRIKE_OFF", withdrawnAt: null } } },
  "winding-up": { closureCase: { is: { type: "WINDING_UP", withdrawnAt: null } } },
  removed: null,
  all: null,
};

// Search and filter conditions, combined with the viewer's visibility filter.
// `includeTin` is false for viewers who may not see TINs, so a search cannot find one.
export function clientListWhere(
  visible: Prisma.ClientWhereInput,
  search: ClientListSearch,
  { includeTin = true }: { includeTin?: boolean } = {},
): Prisma.ClientWhereInput {
  const and: Prisma.ClientWhereInput[] = [visible, { removedAt: search.state === "removed" ? { not: null } : null }];
  if (search.q) {
    const code = search.q.toUpperCase().replace(/\s+/g, "");
    and.push({
      OR: [
        { name: { contains: search.q, mode: "insensitive" } },
        { regNo: { contains: code } },
        ...(includeTin ? [{ tin: { contains: code } }] : []),
      ],
    });
  }
  if (search.entityType) and.push({ entityType: search.entityType });
  if (search.service) and.push({ services: { has: search.service } });
  const state = STATE_WHERE[search.state];
  if (state) and.push(state);
  if (search.payment) and.push({ paymentStatus: search.payment });
  // A Manager filter matches the primary Manager or a joint Manager.
  if (search.managerId) and.push(search.managerId === NO_MANAGER ? { managerId: null } : managedBy(search.managerId));
  if (search.partnerId) and.push({ partnerId: search.partnerId });
  if (search.ownerId) and.push({ ownerId: search.ownerId });
  if (search.fyeMonth) and.push({ fyeMonth: Number(search.fyeMonth) });
  if (search.picId) and.push({ OR: [{ seniorId: search.picId }, { assignedStaff: { some: { staffId: search.picId } } }] });
  return { AND: and };
}

// The letter-bar letter for a client name; names not starting with A–Z go under "#".
export function letterOf(name: string): string {
  const letter = name.trim().charAt(0).toUpperCase();
  return letter >= "A" && letter <= "Z" ? letter : "#";
}

export const JUMP_LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ", "#"];

// Sorts clients A–Z by name, ignoring case, and marks the first of each letter.
export function withLetterStarts<T extends { name: string }>(clients: T[]): (T & { startsLetter: string | null })[] {
  const sorted = [...clients].sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
  let previous = "";
  return sorted.map((client) => {
    const letter = letterOf(client.name);
    const startsLetter = letter === previous ? null : letter;
    previous = letter;
    return { ...client, startsLetter };
  });
}

const DAY_MS = 24 * 60 * 60 * 1000;

// "Updated today", "Updated 3d ago by Aisha".
export function updatedLabel(at: Date, by: string | null, now: Date): string {
  const days = Math.max(0, Math.floor((now.getTime() - at.getTime()) / DAY_MS));
  const when = days === 0 ? "today" : `${days}d ago`;
  return by ? `Updated ${when} by ${by}` : `Updated ${when}`;
}
