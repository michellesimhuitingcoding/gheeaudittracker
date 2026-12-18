import { StatusPill } from "@/components/ui";

// A quiet remark on a finished job whose despatch is not done. Nobody is notified; it just stays visible.
export function DespatchFlag({ days }: { days?: number }) {
  return <StatusPill tone="gold">{days === undefined ? "Despatch not done" : `Despatch not done · ${days}d`}</StatusPill>;
}
