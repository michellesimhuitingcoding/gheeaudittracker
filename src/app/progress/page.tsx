import { redirect } from "next/navigation";

// My Progress is part of the Dashboard now. This keeps old bookmarks and links working.
export default function ProgressPage() {
  redirect("/dashboard");
}
