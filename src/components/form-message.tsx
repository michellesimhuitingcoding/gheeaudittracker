import type { FormState } from "@/lib/form-state";

// Success in a cobalt tint, problems in the navy-and-gold alert style.
export function FormMessage({ state }: { state: FormState }) {
  if (!state) return null;
  if (state.ok) {
    return (
      <p role="status" className="rounded-md border border-cobalt/30 bg-cobalt/10 px-3 py-2 text-sm font-medium text-cobalt">
        {state.message}
      </p>
    );
  }
  if (!state.error) return null;
  return (
    <p role="alert" className="rounded-md border border-navy bg-navy px-3 py-2 text-sm font-medium text-gold">
      {state.error}
    </p>
  );
}

export function FieldError({ state, name }: { state: FormState; name: string }) {
  const messages = state && !state.ok ? state.fieldErrors?.[name] : undefined;
  if (!messages?.length) return null;
  return <p className="text-xs font-semibold text-gold-ink">{messages[0]}</p>;
}
