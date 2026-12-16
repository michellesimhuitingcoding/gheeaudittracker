import { redirect } from "next/navigation";

// Team Overview is part of the Active Portfolio now. This keeps old bookmarks and links working.
export default function TeamPage() {
  redirect("/workload");
}
