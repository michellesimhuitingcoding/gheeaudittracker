import type { NavKey } from "@/lib/navigation";

const PATHS: Record<NavKey | "logout", string[]> = {
  home: ["M3 11l9-7 9 7", "M5 10v10h5v-6h4v6h5V10"],
  clients: ["M4 20V8l8-4 8 4v12", "M9 20v-5h6v5", "M8 10h.01M12 10h.01M16 10h.01"],
  jobs: ["M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v13h-4z"],
  workload: ["M4 6h16", "M4 12h16", "M4 18h16", "M7 4v4M13 10v4M10 16v4"],
  monitor: ["M3 12h4l3-7 4 14 3-7h4"],
  billing: ["M6 3h12v18l-3-2-3 2-3-2-3 2V3z", "M9 8h6M9 12h6"],
  openJobs: ["M12 5v14M5 12h14", "M4 4h16v16H4z"],
  closures: ["M5 21V5l8-2v18", "M13 7h6v14h-6", "M9 11h.01M9 15h.01"],
  calendar: ["M4 6h16v14H4z", "M4 10h16", "M8 3v4M16 3v4"],
  dashboard: ["M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z"],
  timesheet: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 7v5l3 2"],
  notifications: ["M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9", "M10.3 21a1.94 1.94 0 0 0 3.4 0"],
  staff: ["M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M4 21c0-4 4-6 8-6s8 2 8 6"],
  rates: ["M12 3v18", "M16 7H10a3 3 0 0 0 0 6h4a3 3 0 0 1 0 6H7"],
  auditors: ["M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z", "M9 12l2 2 4-4"],
  audit: ["M6 3h9l4 4v14H6z", "M14 3v5h5", "M9 13h7M9 17h7"],
  dataQuality: ["M5 4h14v16H5z", "M8 9l2 2 3-3", "M8 15h8"],
  backup: ["M4 7c0-2 4-3 8-3s8 1 8 3-4 3-8 3-8-1-8-3z", "M4 7v10c0 2 4 3 8 3s8-1 8-3V7", "M4 12c0 2 4 3 8 3s8-1 8-3"],
  settings: ["M4 7h10M18 7h2M4 17h2M10 17h10", "M14 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0", "M6 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0"],
  password: ["M6 11h12v10H6z", "M9 11V7a3 3 0 0 1 6 0v4"],
  logout: ["M15 4h4v16h-4", "M10 8l-4 4 4 4", "M6 12h10"],
};

export function NavIcon({ name, className = "h-5 w-5" }: { name: NavKey | "logout"; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      {PATHS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
