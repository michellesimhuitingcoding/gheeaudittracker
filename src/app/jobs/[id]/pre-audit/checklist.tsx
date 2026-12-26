import { inputClass, labelClass } from "@/components/ui";
import { CONFIRMATIONS, DOC_STATUSES, DOC_STATUS_LABELS, TAX_COMPARISON_ROWS, type PreAuditContent } from "@/lib/preaudit/content";

// The fields of the Manager's marked checklist. Saved through the same section form, versions and permissions as the rest.
export function ChecklistFields({ content, readOnly }: { content: PreAuditContent; readOnly: boolean }) {
  const list = content.checklist;
  const line = (name: string, label: string, value: string) => (
    <label className={labelClass}>
      {label}
      <input name={name} defaultValue={value} readOnly={readOnly} className={inputClass} />
    </label>
  );
  const pick = (name: string, label: string, value: string, options: readonly (readonly [string, string])[]) => (
    <label className={labelClass}>
      {label}
      <select name={name} defaultValue={value} disabled={readOnly} className={inputClass}>
        {options.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-navy/80">Trial balance, bank, debtors and creditors are recorded in the document list above. Add the other marked items here. None of these blocks submission.</p>
      {(["profitLoss", "balanceSheet"] as const).map((key) => (
        <fieldset key={key} className="grid grid-cols-1 gap-3 rounded-md border border-line p-3 md:grid-cols-3">
          <legend className="px-1 text-sm font-semibold text-navy">{key === "profitLoss" ? "Profit and loss account" : "Balance sheet"}</legend>
          {pick(`v.${key}.status`, "Status", list[key].status, DOC_STATUSES.map((status) => [status, DOC_STATUS_LABELS[status]] as const))}
          {line(`v.${key}.note`, "What is missing, or why not applicable", list[key].note)}
          {line(`v.${key}.evidenceRef`, "Evidence or ABOT reference", list[key].evidenceRef)}
        </fieldset>
      ))}
      {CONFIRMATIONS.map(({ key, label, refLabel }) => (
        <fieldset key={key} className="grid grid-cols-1 gap-3 rounded-md border border-line p-3 md:grid-cols-5">
          <legend className="px-1 text-sm font-semibold text-navy">{label}</legend>
          {pick(`v.${key}.applies`, "Applies?", list[key].applies, [["", "Not checked"], ["YES", "Yes"], ["NOT_APPLICABLE", "Not applicable"]])}
          {line(`v.${key}.reason`, "If not applicable, why", list[key].reason)}
          {pick(`v.${key}.prepared`, "Prepared", list[key].prepared, [["", "Not yet"], ["YES", "Prepared"]])}
          {pick(`v.${key}.reply`, "Reply received", list[key].reply, [["", "Not yet"], ["YES", "Received"]])}
          {line(`v.${key}.ref`, refLabel, list[key].ref)}
        </fieldset>
      ))}
      <fieldset className="grid grid-cols-1 gap-3 rounded-md border border-line p-3 md:grid-cols-2">
        <legend className="px-1 text-sm font-semibold text-navy">Taxation comparison (loss during year)</legend>
        <p className="text-sm text-navy md:col-span-2">Compare in the working paper: {TAX_COMPARISON_ROWS.join("; ")}. Record where it is. Do not type tax amounts here.</p>
        {line("v.taxSource", "Source and period", list.taxSource)}
        {line("v.taxRef", "Working paper or evidence reference", list.taxRef)}
        <div className="md:col-span-2">{line("v.taxNote", "Note on a loss or difference", list.taxNote)}</div>
      </fieldset>
    </div>
  );
}
