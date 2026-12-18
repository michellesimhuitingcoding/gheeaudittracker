import { secretarialClientWhere, secretarialListingWhere } from "@/lib/clients/permissions";
import { db } from "@/lib/db";

// Secretarial open a company that is in their Master Listing (Sdn Bhd with the Secretarial service), or that has an audit job
// at Final review onwards or a strike off or winding up case. The company page and the side panel both ask this.
export async function secretarialMaySeeClient(clientId: string): Promise<boolean> {
  return (await db.client.count({ where: { AND: [{ id: clientId }, { OR: [secretarialListingWhere, secretarialClientWhere] }] } })) > 0;
}
