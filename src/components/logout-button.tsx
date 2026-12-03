"use client";

import { signOut } from "next-auth/react";

export function LogoutButton() {
  return (
    <button
      type="button"
      onClick={() => signOut({ callbackUrl: "/login" })}
      className="rounded border border-line px-3 py-1.5 text-sm text-navy hover:bg-alabaster"
    >
      Log out
    </button>
  );
}
