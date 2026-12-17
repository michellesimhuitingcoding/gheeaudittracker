import type { ReactNode } from "react";
import { BrandLogo, FirmLogoBanner } from "@/components/brand-logo";

// Thin diagonal lines and a few rings, drawn in cobalt over the navy panel.
function PanelPattern() {
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
      <defs>
        <pattern id="auth-lines" width="28" height="28" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="28" stroke="#233b96" strokeWidth="1" strokeOpacity="0.35" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#auth-lines)" />
      <circle cx="100%" cy="100%" r="180" fill="none" stroke="#b59428" strokeOpacity="0.6" strokeWidth="1.5" />
      <circle cx="100%" cy="100%" r="120" fill="none" stroke="#b59428" strokeOpacity="0.45" strokeWidth="1.5" />
      <circle cx="0" cy="0" r="140" fill="none" stroke="#233b96" strokeOpacity="0.6" strokeWidth="1.5" />
    </svg>
  );
}

// The large two-panel card shared by the login and password pages: a navy
// brand panel (stacked on top on phones) beside the white form panel.
export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 bg-alabaster px-4 py-10">
      <FirmLogoBanner />
      <div className="grid w-full max-w-4xl overflow-hidden rounded-2xl border border-line bg-white shadow-xl shadow-navy/10 md:min-h-[520px] md:grid-cols-[5fr_6fr]">
        <div className="relative flex items-center justify-center overflow-hidden bg-navy px-8 py-12 md:justify-start md:px-12">
          <PanelPattern />
          <div className="relative">
            <BrandLogo variant="login" />
          </div>
        </div>
        <div className="flex flex-col">
          <div className="flex h-1.5" aria-hidden>
            <div className="flex-1 bg-cobalt" />
            <div className="w-1/4 bg-gold" />
          </div>
          <div className="flex flex-1 flex-col justify-center gap-8 px-6 py-10 sm:px-12">
            <h1 className="text-2xl font-semibold text-navy">{title}</h1>
            {children}
          </div>
        </div>
      </div>
    </main>
  );
}
