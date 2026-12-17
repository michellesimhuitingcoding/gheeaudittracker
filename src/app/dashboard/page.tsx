import { redirect } from "next/navigation";

// The dashboard is now part of Home.
export default function DashboardPage() {
  redirect("/");
}
