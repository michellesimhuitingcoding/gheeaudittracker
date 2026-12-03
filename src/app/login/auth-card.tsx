import type { ReactNode } from "react";
import { BrandLogo } from "@/components/brand-logo";

// The centred card shared by the login and password pages.
export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="flex flex-1 items-center justify-center bg-alabaster px-4 py-10">
      <div className="w-full max-w-sm overflow-hidden rounded-lg border border-line bg-white shadow-sm">
        <div className="flex h-1.5" aria-hidden>
          <div className="flex-1 bg-cobalt" />
          <div className="w-1/4 bg-gold" />
        </div>
        <div className="flex flex-col gap-6 p-6">
          <BrandLogo variant="login" />
          <h1 className="text-center text-base font-semibold text-navy">{title}</h1>
          {children}
        </div>
      </div>
    </main>
  );
}
