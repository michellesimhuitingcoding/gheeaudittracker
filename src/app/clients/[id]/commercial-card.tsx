"use client";

import { useEffect, useState } from "react";
import { FieldError, FormMessage } from "@/components/form-message";
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass, StatusPill } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type { FormState } from "@/lib/form-state";
import type { CommercialCard, FeePeriod, SalesPeriod, SalesVersion } from "@/lib/commercial/card";
import {
  FEE_SERVICE_LABELS,
  FEE_SOURCES,
  FEE_SOURCE_LABELS,
  FEE_STATUSES,
  FEE_STATUS_LABELS,
  SALES_SOURCES,
  SALES_SOURCE_LABELS,
  SALES_STATUSES,
  SALES_STATUS_LABELS,
  formatRm,
  fromCents,
  periodMonths,
  type FeeService,
} from "@/lib/commercial/rules";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;
const show = (iso: string) => iso.split("-").reverse().join("/");
const when = (isoTime: string) => new Date(isoTime).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const salesTone = (status: string) => (status === "PRELIMINARY" ? "gold" : "cobalt");
const rm = (cents: number | null) => formatRm(cents);
const money = (cents: number) => fromCents(cents);

// ---- Sales ----

function SalesForm({ action, card, existing, defaults, onDone }: { action: Action; card: CommercialCard; existing: SalesPeriod | null; defaults: { start: string; end: string }; onDone: () => void }) {
  const [state, onSubmit, pending] = useFormAction(action);
  const [source, setSource] = useState(existing?.current.source ?? "CLIENT_PROVIDED");
  // A saved form closes, so it does not look as if the figure is still wanted.
  useEffect(() => {
    if (state?.ok) onDone();
    // Only a new result closes the form; `onDone` is a new function on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  const current = existing?.current ?? null;
  const settled = current !== null && current.status !== "PRELIMINARY";
  const statuses = SALES_STATUSES.filter((status) => status === "PRELIMINARY" || card.canConfirmSales);
  return (
    <form onSubmit={onSubmit} className="mt-2 flex flex-wrap items-end gap-3 rounded-md border border-line bg-alabaster p-3">
      <input type="hidden" name="expectedRevisionNo" value={current?.revisionNo ?? 0} />
      <label className={labelClass}>
        Period starts
        <input type="date" name="periodStart" required defaultValue={current?.periodStart ?? defaults.start} className={`${inputClass} !w-44`} />
      </label>
      <label className={labelClass}>
        Period ends
        <input type="date" name="periodEnd" required defaultValue={current?.periodEnd ?? defaults.end} readOnly={Boolean(existing)} className={`${inputClass} !w-44`} />
        <FieldError state={state} name="periodEnd" />
      </label>
      <label className={labelClass}>
        Annual sales (RM)
        <input name="amount" required inputMode="decimal" defaultValue={current ? money(current.amountCents) : ""} className={`${inputClass} !w-44`} />
        <FieldError state={state} name="amount" />
      </label>
      <label className={labelClass}>
        Status
        <select name="status" defaultValue={current?.status ?? "PRELIMINARY"} className={`${inputClass} !w-48`}>
          {statuses.map((status) => (
            <option key={status} value={status}>
              {SALES_STATUS_LABELS[status]}
            </option>
          ))}
        </select>
        <FieldError state={state} name="status" />
      </label>
      <label className={labelClass}>
        Source
        <select name="source" value={source} onChange={(event) => setSource(event.target.value as typeof source)} className={`${inputClass} !w-64`}>
          {SALES_SOURCES.map((value) => (
            <option key={value} value={value}>
              {SALES_SOURCE_LABELS[value]}
            </option>
          ))}
        </select>
        <FieldError state={state} name="source" />
      </label>
      {source === "OTHER" && (
        <label className={labelClass}>
          Which source?
          <input name="sourceNote" required minLength={3} maxLength={200} defaultValue={current?.sourceNote ?? ""} className={inputClass} />
          <FieldError state={state} name="sourceNote" />
        </label>
      )}
      {settled && (
        <label className={`${labelClass} min-w-56 flex-1`}>
          Reason for the correction (required)
          <input name="reason" required minLength={3} maxLength={200} className={inputClass} />
          <FieldError state={state} name="reason" />
        </label>
      )}
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Saving…" : settled ? "Save correction" : "Save"}
      </button>
      <button type="button" onClick={onDone} className={secondaryButtonClass}>
        Close
      </button>
      <div className="basis-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

function SalesRow({ action, card, period, defaults }: { action: Action; card: CommercialCard; period: SalesPeriod; defaults: { start: string; end: string } }) {
  const [open, setOpen] = useState(false);
  const current = period.current;
  const settled = current.status !== "PRELIMINARY";
  const allowed = card.canEnterSales && (!settled || card.canConfirmSales);
  return (
    <>
      <tr className="border-t border-line align-top">
        <td className="py-1.5 pr-3 whitespace-nowrap">
          {show(current.periodStart)} to {show(current.periodEnd)}
          <div className="text-xs text-navy/80">{periodMonths(current.periodStart, current.periodEnd)} months</div>
        </td>
        <td className="py-1.5 pr-3 whitespace-nowrap font-medium">{rm(current.amountCents)}</td>
        <td className="py-1.5 pr-3">
          <StatusPill tone={salesTone(current.status)}>{SALES_STATUS_LABELS[current.status]}</StatusPill>
        </td>
        <td className="py-1.5 pr-3">
          {SALES_SOURCE_LABELS[current.source]}
          {current.sourceNote ? ` (${current.sourceNote})` : ""}
          <div className="text-xs text-navy/80">
            {current.by}, {when(current.at)}
          </div>
        </td>
        <td className="py-1.5 text-right">
          {allowed ? (
            <button type="button" onClick={() => setOpen(!open)} className={secondaryButtonClass}>
              {settled ? "Correct…" : "Update…"}
            </button>
          ) : settled ? (
            <span className="text-xs text-navy/80">Locked</span>
          ) : null}
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={5}>
            <SalesForm action={action} card={card} existing={period} defaults={defaults} onDone={() => setOpen(false)} />
          </td>
        </tr>
      )}
    </>
  );
}

function SalesHistory({ periods }: { periods: SalesPeriod[] }) {
  const all: SalesVersion[] = periods.flatMap((period) => period.history).sort((a, b) => b.at.localeCompare(a.at));
  return (
    <details>
      <summary className="cursor-pointer text-sm font-semibold text-cobalt">Sales history ({all.length} versions)</summary>
      <table className="mt-2 w-full min-w-[40rem] text-left text-sm">
        <thead>
          <tr className="text-xs text-navy/80">
            <th className="pr-3">Period end</th>
            <th className="pr-3">Version</th>
            <th className="pr-3">Sales</th>
            <th className="pr-3">Status</th>
            <th className="pr-3">Source</th>
            <th className="pr-3">Reason</th>
            <th>Recorded</th>
          </tr>
        </thead>
        <tbody>
          {all.map((row) => (
            <tr key={`${row.periodEnd}-${row.revisionNo}`} className="border-t border-line align-top">
              <td className="py-1 pr-3 whitespace-nowrap">{show(row.periodEnd)}</td>
              <td className="py-1 pr-3">{row.revisionNo}</td>
              <td className="py-1 pr-3 whitespace-nowrap">{rm(row.amountCents)}</td>
              <td className="py-1 pr-3">{SALES_STATUS_LABELS[row.status]}</td>
              <td className="py-1 pr-3">{SALES_SOURCE_LABELS[row.source]}</td>
              <td className="py-1 pr-3">{row.reason ?? "—"}</td>
              <td className="py-1 whitespace-nowrap">
                {row.by}, {when(row.at)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

export function SalesSection({ card, action, defaults }: { card: CommercialCard; action: Action; defaults: { start: string; end: string } }) {
  const [adding, setAdding] = useState(false);
  const comparison = card.comparison;
  return (
    <div className="flex flex-col gap-3 text-sm">
      {card.sales.length === 0 ? (
        <p className="text-navy/80">Annual sales: Not recorded.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left">
            <thead>
              <tr className="text-xs text-navy/80">
                <th className="pr-3">Financial period</th>
                <th className="pr-3">Annual sales</th>
                <th className="pr-3">Status</th>
                <th className="pr-3">Source</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {card.sales.map((period) => (
                <SalesRow key={period.periodEnd} action={action} card={card} period={period} defaults={defaults} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {comparison && (
        <p className="rounded-md bg-readonly px-3 py-2 text-navy">
          {comparison.kind === "UNAVAILABLE" || comparison.kind === "PREVIOUS_NIL" ? (
            <>Year on year: {comparison.note}</>
          ) : (
            <>
              Year on year: {comparison.changeCents >= 0 ? "up" : "down"} {rm(Math.abs(comparison.changeCents))}
              {comparison.changePct !== null ? ` (${comparison.changePct > 0 ? "+" : ""}${comparison.changePct}%)` : ""}
              {comparison.differentLength && (
                <>
                  {" "}
                  · The periods differ ({comparison.monthsCurrent} and {comparison.monthsPrevious} months). Planning estimate only, annualised: {rm(comparison.annualisedCurrentCents)} against {rm(comparison.annualisedPreviousCents)}
                  {comparison.annualisedChangePct !== null ? ` (${comparison.annualisedChangePct > 0 ? "+" : ""}${comparison.annualisedChangePct}%)` : ""}.
                </>
              )}
              {comparison.preliminary && " · Based on a Preliminary figure."}
            </>
          )}
        </p>
      )}
      {card.canEnterSales && (adding ? <SalesForm action={action} card={card} existing={null} defaults={defaults} onDone={() => setAdding(false)} /> : (
        <button type="button" onClick={() => setAdding(true)} className={`${secondaryButtonClass} self-start`}>
          {card.sales.some((row) => row.periodEnd === defaults.end) ? "Add another period" : "Add a period"}
        </button>
      ))}
      {card.sales.length > 0 && <SalesHistory periods={card.sales} />}
    </div>
  );
}

// ---- Fees ----

function FeeForm({ action, existing, target, onDone }: { action: Action; existing: FeePeriod | null; target: { service: FeeService; periodEnd: string }; onDone: () => void }) {
  const [state, onSubmit, pending] = useFormAction(action);
  const [source, setSource] = useState(existing?.inForce?.source ?? "ENGAGEMENT_LETTER");
  const [na, setNa] = useState(existing?.inForce?.notApplicable ?? false);
  const [mp, setMp] = useState(false);
  const base = existing?.inForce ?? null;
  return (
    <form onSubmit={onSubmit} className="mt-2 flex flex-wrap items-end gap-3 rounded-md border border-line bg-alabaster p-3">
      <input type="hidden" name="expectedRevisionNo" value={existing?.latestRevisionNo ?? 0} />
      {existing ? (
        <>
          <input type="hidden" name="service" value={existing.service} />
          <input type="hidden" name="periodEnd" value={existing.periodEnd} />
        </>
      ) : (
        <>
          <label className={labelClass}>
            Service
            <select name="service" defaultValue={target.service} className={`${inputClass} !w-32`}>
              <option value="AUDIT">Audit</option>
              <option value="TAX">Tax</option>
            </select>
          </label>
          <label className={labelClass}>
            Financial year end
            <input type="date" name="periodEnd" required defaultValue={target.periodEnd} className={`${inputClass} !w-44`} />
            <FieldError state={state} name="periodEnd" />
          </label>
        </>
      )}
      <label className={labelClass}>
        Agreed fee (RM)
        <input name="amount" disabled={na} inputMode="decimal" defaultValue={base?.amountCents != null ? money(base.amountCents) : ""} className={`${inputClass} !w-40`} />
        <FieldError state={state} name="amount" />
      </label>
      <label className="flex items-center gap-2 pb-2 text-sm text-navy">
        <input type="checkbox" name="notApplicable" checked={na} onChange={(event) => setNa(event.target.checked)} />
        Not applicable
      </label>
      <label className={labelClass}>
        Status
        <select name="status" defaultValue={base?.status ?? "CONFIRMED"} className={`${inputClass} !w-40`}>
          {FEE_STATUSES.map((status) => (
            <option key={status} value={status}>
              {FEE_STATUS_LABELS[status]}
            </option>
          ))}
        </select>
      </label>
      <label className={labelClass}>
        Source
        <select name="source" value={source} onChange={(event) => setSource(event.target.value as typeof source)} className={`${inputClass} !w-60`}>
          {FEE_SOURCES.map((value) => (
            <option key={value} value={value}>
              {FEE_SOURCE_LABELS[value]}
            </option>
          ))}
        </select>
        <FieldError state={state} name="source" />
      </label>
      {source === "OTHER" && (
        <label className={labelClass}>
          Which source?
          <input name="sourceNote" required minLength={3} maxLength={200} className={inputClass} />
          <FieldError state={state} name="sourceNote" />
        </label>
      )}
      <label className={labelClass}>
        Effective from
        <input type="date" name="effectiveFrom" className={`${inputClass} !w-44`} />
        <FieldError state={state} name="effectiveFrom" />
      </label>
      <label className={`${labelClass} min-w-56 flex-1`}>
        Reason (required)
        <input name="reason" required minLength={3} maxLength={200} placeholder="For example: new engagement letter, scope grew" className={inputClass} />
        <FieldError state={state} name="reason" />
      </label>
      <label className="flex items-center gap-2 pb-2 text-sm text-navy">
        <input type="checkbox" checked={mp} onChange={(event) => setMp(event.target.checked)} />
        Managing Partner approved it verbally (only where firm policy requires)
      </label>
      {mp && (
        <>
          <label className={labelClass}>
            Approved by
            <input name="mpApprovedBy" required maxLength={100} className={`${inputClass} !w-48`} />
          </label>
          <label className={labelClass}>
            On
            <input type="date" name="mpApprovedOn" required className={`${inputClass} !w-44`} />
            <FieldError state={state} name="mpApprovedOn" />
          </label>
          <label className={`${labelClass} min-w-48 flex-1`}>
            Note
            <input name="mpApprovalNote" maxLength={200} className={inputClass} />
          </label>
        </>
      )}
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "Saving…" : "Save"}
      </button>
      <button type="button" onClick={onDone} className={secondaryButtonClass}>
        Close
      </button>
      <div className="basis-full">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

function FeeRow({ action, card, period }: { action: Action; card: CommercialCard; period: FeePeriod }) {
  const [open, setOpen] = useState(false);
  const row = period.inForce;
  return (
    <>
      <tr className="border-t border-line align-top">
        <td className="py-1.5 pr-3">{FEE_SERVICE_LABELS[period.service]}</td>
        <td className="py-1.5 pr-3 whitespace-nowrap">Year end {show(period.periodEnd)}</td>
        <td className="py-1.5 pr-3 whitespace-nowrap font-medium">{row ? (row.notApplicable ? "Not applicable" : rm(row.amountCents)) : "Not recorded"}</td>
        <td className="py-1.5 pr-3">{row ? <StatusPill tone={row.status === "PRELIMINARY" ? "gold" : "cobalt"}>{FEE_STATUS_LABELS[row.status]}</StatusPill> : "—"}</td>
        <td className="py-1.5 pr-3">
          {row ? FEE_SOURCE_LABELS[row.source] : "—"}
          {row && <div className="text-xs text-navy/80">From {show(row.effectiveFrom)}</div>}
          {period.scheduled && <div className="text-xs text-navy/80">Next: {period.scheduled.notApplicable ? "Not applicable" : rm(period.scheduled.amountCents)} from {show(period.scheduled.effectiveFrom)}</div>}
        </td>
        <td className="py-1.5 text-right">
          {card.canReviseFees && (
            <button type="button" onClick={() => setOpen(!open)} className={secondaryButtonClass}>
              Revise…
            </button>
          )}
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={6}>
            <FeeForm action={action} existing={period} target={{ service: period.service, periodEnd: period.periodEnd }} onDone={() => setOpen(false)} />
          </td>
        </tr>
      )}
    </>
  );
}

export function FeesSection({ card, action, defaultEnd }: { card: CommercialCard; action: Action; defaultEnd: string }) {
  const [adding, setAdding] = useState(false);
  // The combined fee of the latest year that has both parts, worked out here, never typed in.
  const latestEnd = card.fees[0]?.periodEnd ?? null;
  const part = (service: FeeService) => card.fees.find((row) => row.periodEnd === latestEnd && row.service === service)?.inForce ?? null;
  const audit = part("AUDIT");
  const tax = part("TAX");
  const known = (row: typeof audit) => (row && !row.notApplicable && row.amountCents !== null ? row.amountCents : 0);
  const complete = Boolean(audit && tax);
  return (
    <div className="flex flex-col gap-3 text-sm">
      {card.fees.length === 0 ? (
        <p className="text-navy/80">Agreed fees: Not recorded.</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left">
              <thead>
                <tr className="text-xs text-navy/80">
                  <th className="pr-3">Service</th>
                  <th className="pr-3">Period</th>
                  <th className="pr-3">Agreed fee</th>
                  <th className="pr-3">Status</th>
                  <th className="pr-3">Source</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {card.fees.map((period) => (
                  <FeeRow key={`${period.service}-${period.periodEnd}`} action={action} card={card} period={period} />
                ))}
              </tbody>
            </table>
          </div>
          {latestEnd && (
            <p className="rounded-md bg-readonly px-3 py-2 text-navy">
              Combined agreed fee, year end {show(latestEnd)} (calculated):{" "}
              {complete ? <strong>{rm(known(audit) + known(tax))}</strong> : <>incomplete. Known so far {rm(known(audit) + known(tax))}; {audit ? "Tax" : "Audit"} fee Not recorded.</>}
            </p>
          )}
        </>
      )}
      {card.lastBilled && (
        <p className="text-xs text-navy/80">
          Last billed: {rm(card.lastBilled.cents)} on {show(card.lastBilled.on)}. This is a billing record. It never changes the agreed fee above.
        </p>
      )}
      {card.canReviseFees && (adding ? <FeeForm action={action} existing={null} target={{ service: "AUDIT", periodEnd: defaultEnd }} onDone={() => setAdding(false)} /> : (
        <button type="button" onClick={() => setAdding(true)} className={`${secondaryButtonClass} self-start`}>
          Add an agreed fee
        </button>
      ))}
      {card.fees.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-semibold text-cobalt">Fee revision history</summary>
          <table className="mt-2 w-full min-w-[44rem] text-left text-sm">
            <thead>
              <tr className="text-xs text-navy/80">
                <th className="pr-3">Service, year end</th>
                <th className="pr-3">Version</th>
                <th className="pr-3">Fee</th>
                <th className="pr-3">Was</th>
                <th className="pr-3">From</th>
                <th className="pr-3">Reason</th>
                <th>Revised by</th>
              </tr>
            </thead>
            <tbody>
              {card.fees
                .flatMap((period) => period.history)
                .sort((a, b) => b.at.localeCompare(a.at))
                .map((row) => (
                  <tr key={`${row.service}-${row.periodEnd}-${row.revisionNo}`} className="border-t border-line align-top">
                    <td className="py-1 pr-3">
                      {FEE_SERVICE_LABELS[row.service]}, {show(row.periodEnd)}
                    </td>
                    <td className="py-1 pr-3">{row.revisionNo}</td>
                    <td className="py-1 pr-3 whitespace-nowrap">{row.notApplicable ? "Not applicable" : rm(row.amountCents)}</td>
                    <td className="py-1 pr-3 whitespace-nowrap">{row.previousCents === null ? "—" : rm(row.previousCents)}</td>
                    <td className="py-1 pr-3 whitespace-nowrap">{show(row.effectiveFrom)}</td>
                    <td className="py-1 pr-3">
                      {row.reason}
                      {row.mp ? ` · MP approval: ${row.mp}` : ""}
                    </td>
                    <td className="py-1 whitespace-nowrap">
                      {row.by} ({row.role}), {when(row.at)}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </details>
      )}
    </div>
  );
}
