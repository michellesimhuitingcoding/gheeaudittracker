import { secretarialClientWhere, secretarialListingWhere } from "@/lib/clients/permissions";
import { db } from "@/lib/db";

// Every staff member reads a company's ordinary details, Secretarial included. This is reading only: Secretarial still see
// no jobs, notes, payment or progress of a company beyond the stages they work on. The company page and the side panel ask this.
export async function secretarialMaySeeClient(clientId: string): Promise<boolean> {
  return (await db.client.count({ where: { id: clientId } })) > 0;
}

// Companies Secretarial work on (their portfolio and filings), kept for the lists that are about their own work.
export async function secretarialWorksOnClient(clientId: string): Promise<boolean> {
  return (await db.client.count({ where: { AND: [{ id: clientId }, { OR: [secretarialListingWhere, secretarialClientWhere] }] } })) > 0;
}
