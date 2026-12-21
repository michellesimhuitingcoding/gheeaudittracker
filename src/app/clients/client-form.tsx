"use client";

import { useState } from "react";
import { FieldError, FormMessage } from "@/components/form-message";
import { FormSection, inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { useFormAction } from "@/components/use-form-action";
import type {
  ClientStatus,
  EntityType,
  PaymentStatus,
  Service,
} from "@/generated/prisma/enums";
import {
  CLIENT_STATUSES,
  CLIENT_STATUS_LABELS,
  ENTITY_TYPES,
  ENTITY_TYPE_LABELS,
  MONTHS,
  PAYMENT_STATUSES,
  PAYMENT_STATUS_LABELS,
  SERVICES,
  SERVICE_LABELS,
} from "@/lib/clients/options";
import type { AuditFirmOption } from "@/lib/audit-firms/service";
import type { ClientPeopleOptions, PersonOption } from "@/lib/clients/queries";
import type { FormState } from "@/lib/form-state";
import { StaffPicker } from "./staff-picker";

export type ClientFormValues = {
  name: string;
  entityType: EntityType;
  regNo: string | null;
  tin: string | null;
  fyeDay: number;
  fyeMonth: number;
  incorporationDate: string | null;
  ownerId: string;
  managerId: string | null;
  partnerId: string | null;
  seniorId: string | null;
  secretarialId?: string | null;
  secretarialFirm?: string | null;
  assignedStaffIds: string[];
  services: Service[];
  dormant: boolean;
  investmentHolding?: boolean | null;
  status: ClientStatus;
  paymentStatus: PaymentStatus;
  auditFirmId: string | null;
  signingPartnerIds: string[];
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  address: string | null;
};

const wideLabelClass = `${labelClass} md:col-span-2`;
const groupClass = "flex min-w-0 flex-col gap-1.5 text-sm font-medium text-navy md:col-span-2";
const DAYS = Array.from({ length: 31 }, (_, index) => index + 1);

// Dropdown options flag people who are away today.
const optionLabel = (person: PersonOption) => (person.away ? `${person.name} — AWAY (${person.awayPeriod})` : person.name);

export function ClientForm({
  action,
  values,
  people,
  auditFirms,
  ownerLocked,
  leadsLocked = false,
  identityLocked = false,
  canEditPayment,
  submitLabel,
  olderJobStaff = [],
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  values?: ClientFormValues;
  people: ClientPeopleOptions;
  auditFirms: AuditFirmOption[];
  ownerLocked: boolean;
  // The Manager and Partner can only be changed by Admin or a Partner.
  leadsLocked?: boolean;
  identityLocked?: boolean;
  canEditPayment: boolean;
  submitLabel: string;
  // People kept on for an older unfinished job (not part of the standing team).
  olderJobStaff?: string[];
}) {
  const [state, onSubmit, pending] = useFormAction(action);
  // An existing client shows just the names; the choices open on Change, or when one of them is wrong.
  const [changing, setChanging] = useState(!values);
  const [pic, setPic] = useState(values?.seniorId ?? "");
  const [manager, setManager] = useState(values?.managerId ?? "");
  // Changing the primary Manager of an existing company needs a reason, which is kept with the change.
  const managerChanging = Boolean(values) && manager !== (values?.managerId ?? "");
  const peopleWrong = Boolean(state && !state.ok && ["ownerId", "managerId", "managerChangeReason", "partnerId", "seniorId", "secretarialId", "assignedStaffIds"].some((field) => state.fieldErrors?.[field]));
  const showPickers = changing || peopleWrong;
  const nameOf = (id: string | null | undefined, list: PersonOption[]) => list.find((person) => person.id === id)?.name ?? "—";
  const assistants = people.assignable.filter((person) => values?.assignedStaffIds.includes(person.id)).map((person) => person.name);

  return (
    <form onSubmit={onSubmit} className="flex max-w-5xl flex-col gap-6">
      {identityLocked && values ? (
        <FormSection title="Identity">
          <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 md:col-span-2 lg:grid-cols-3">
            {[
              ["Client name", values.name],
              ["Entity type", ENTITY_TYPE_LABELS[values.entityType as keyof typeof ENTITY_TYPE_LABELS]],
              ["Registration no.", values.regNo],
              ["TIN", values.tin],
              ["Financial year end", `${values.fyeDay} ${MONTHS[Number(values.fyeMonth) - 1]}`],
              ["Incorporation date", values.incorporationDate],
              ["Contact name", values.contactName],
              ["Contact phone", values.contactPhone],
              ["Contact email", values.contactEmail],
              ["Address", values.address],
            ].map(([label, value]) => (
              <div key={label} className="flex flex-col">
                <dt className="text-xs text-navy/80">{label}</dt>
                <dd className="text-navy">{value || "—"}</dd>
              </div>
            ))}
          </dl>
          {(["name", "entityType", "regNo", "tin", "fyeDay", "fyeMonth", "incorporationDate", "contactName", "contactPhone", "contactEmail", "address"] as const).map((field) => (
            <input key={field} type="hidden" name={field} value={values[field] ?? ""} />
          ))}
          <p className="text-xs text-navy/80 md:col-span-2">Only Audit Administrative, its assistant and Master Admin change these.</p>
        </FormSection>
      ) : (
        <FormSection title="Identity">
          <label className={wideLabelClass}>
            Client name
            <input name="name" defaultValue={values?.name} required className={inputClass} />
            <FieldError state={state} name="name" />
          </label>
          <label className={labelClass}>
            Entity type
            <select name="entityType" defaultValue={values?.entityType ?? ""} required className={inputClass}>
              <option value="" disabled>
                Choose an entity type
              </option>
              {ENTITY_TYPES.map((type) => (
                <option key={type} value={type}>
                  {ENTITY_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
            <FieldError state={state} name="entityType" />
          </label>
          <label className={labelClass}>
            Registration no.
            <input name="regNo" defaultValue={values?.regNo ?? ""} className={inputClass} />
            <FieldError state={state} name="regNo" />
          </label>
          <label className={labelClass}>
            TIN
            <input name="tin" defaultValue={values?.tin ?? ""} className={inputClass} />
            <FieldError state={state} name="tin" />
          </label>
          <div className="grid grid-cols-2 gap-4">
            <label className={labelClass}>
              FYE day
              <select name="fyeDay" defaultValue={values?.fyeDay ?? ""} required className={inputClass}>
                <option value="" disabled>
                  Day
                </option>
                {DAYS.map((day) => (
                  <option key={day} value={day}>
                    {day}
                  </option>
                ))}
              </select>
              <FieldError state={state} name="fyeDay" />
            </label>
            <label className={labelClass}>
              FYE month
              <select name="fyeMonth" defaultValue={values?.fyeMonth ?? ""} required className={inputClass}>
                <option value="" disabled>
                  Month
                </option>
                {MONTHS.map((month, index) => (
                  <option key={month} value={index + 1}>
                    {month}
                  </option>
                ))}
              </select>
              <FieldError state={state} name="fyeMonth" />
            </label>
          </div>
          <label className={labelClass}>
            Incorporation date
            <input
              name="incorporationDate"
              type="date"
              defaultValue={values?.incorporationDate ?? ""}
              className={inputClass}
            />
            <FieldError state={state} name="incorporationDate" />
          </label>
          <label className={labelClass}>
            Contact name
            <input name="contactName" defaultValue={values?.contactName ?? ""} className={inputClass} />
          </label>
          <label className={labelClass}>
            Contact phone
            <input name="contactPhone" defaultValue={values?.contactPhone ?? ""} className={inputClass} />
          </label>
          <label className={wideLabelClass}>
            Contact email
            <input name="contactEmail" type="email" defaultValue={values?.contactEmail ?? ""} className={inputClass} />
            <FieldError state={state} name="contactEmail" />
          </label>
          <label className={wideLabelClass}>
            Address
            <textarea name="address" defaultValue={values?.address ?? ""} rows={3} className={inputClass} />
          </label>
        </FormSection>
      )}

      <div id="people" className="scroll-mt-20">
      <FormSection title="People">
        {!showPickers && (
          <div className="flex flex-col items-start gap-3 md:col-span-2">
            <dl className="grid w-full grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
              {[
                ["Manager", nameOf(values?.managerId, people.managers)],
                ["Partner", nameOf(values?.partnerId, people.partners)],
                ["Person in charge", nameOf(values?.seniorId, people.seniors)],
                ["Secretarial", nameOf(values?.secretarialId, people.secretarials)],
                ["Assisting staff", assistants.join(", ") || "—"],
                ...(olderJobStaff.length > 0 ? [["Still working an older job", olderJobStaff.join(", ")]] : []),
                ["Sourced by", nameOf(values?.ownerId, people.owners)],
              ].map(([label, name]) => (
                <div key={label} className="flex flex-col">
                  <dt className="text-xs text-navy/80">{label}</dt>
                  <dd className="text-navy">{name}</dd>
                </div>
              ))}
            </dl>
            <button type="button" onClick={() => setChanging(true)} className={secondaryButtonClass}>
              Change
            </button>
          </div>
        )}
        <div className={showPickers ? "contents" : "hidden"}>
        <label className={labelClass}>
          Sourced by (owner)
          <select
            name="ownerId"
            defaultValue={values?.ownerId ?? ""}
            required
            disabled={ownerLocked}
            className={inputClass}
          >
            <option value="" disabled>
              Choose a staff member
            </option>
            {people.owners.map((person) => (
              <option key={person.id} value={person.id}>
                {optionLabel(person)}
              </option>
            ))}
          </select>
          {ownerLocked && values && <input type="hidden" name="ownerId" value={values.ownerId} />}
          {ownerLocked && <span className="text-xs text-navy/80">Locked after intake. Ask Admin to change it.</span>}
          <FieldError state={state} name="ownerId" />
        </label>
        <label className={labelClass}>
          Manager
          <select name="managerId" defaultValue={values?.managerId ?? ""} onChange={(event) => setManager(event.target.value)} disabled={leadsLocked} className={inputClass}>
            <option value="">Not assigned</option>
            {people.managers.map((person) => (
              <option key={person.id} value={person.id}>
                {optionLabel(person)}
              </option>
            ))}
          </select>
          {leadsLocked && <input type="hidden" name="managerId" value={values?.managerId ?? ""} />}
          {leadsLocked && <span className="text-xs text-navy/80">Ask Admin or a Partner to change it.</span>}
          <FieldError state={state} name="managerId" />
        </label>
        {managerChanging && (
          <label className={`${labelClass} md:col-span-2`}>
            Why is the Manager changing? (required; kept in the Manager history, seen only by those who may change Managers)
            <input name="managerChangeReason" required minLength={3} maxLength={200} placeholder="For example: handover after resignation, portfolio rebalanced" className={inputClass} />
            <FieldError state={state} name="managerChangeReason" />
          </label>
        )}
        <label className={labelClass}>
          Partner
          <select name="partnerId" defaultValue={values?.partnerId ?? ""} disabled={leadsLocked} className={inputClass}>
            <option value="">Not assigned</option>
            {people.partners.map((person) => (
              <option key={person.id} value={person.id}>
                {optionLabel(person)}
              </option>
            ))}
          </select>
          {leadsLocked && <input type="hidden" name="partnerId" value={values?.partnerId ?? ""} />}
          <FieldError state={state} name="partnerId" />
        </label>
        <label className={labelClass}>
          Senior
          <select name="seniorId" value={pic} onChange={(event) => setPic(event.target.value)} className={inputClass}>
            <option value="">Not assigned</option>
            {people.seniors.map((person) => (
              <option key={person.id} value={person.id}>
                {optionLabel(person)}
              </option>
            ))}
          </select>
          <FieldError state={state} name="seniorId" />
        </label>
        <label className={labelClass}>
          Secretarial
          <select name="secretarialId" defaultValue={values?.secretarialId ?? ""} className={inputClass}>
            <option value="">Not assigned</option>
            {people.secretarials.map((person) => (
              <option key={person.id} value={person.id}>
                {optionLabel(person)}
              </option>
            ))}
          </select>
          <span className="text-xs text-navy/80">Looks after the acknowledgement and the MBRS for this company.</span>
          <FieldError state={state} name="secretarialId" />
        </label>
        <div className={groupClass}>
          Assigned staff (on the job or assisting)
          <StaffPicker name="assignedStaffIds" people={people.assignable} selected={values?.assignedStaffIds ?? []} exclude={pic} />
          <FieldError state={state} name="assignedStaffIds" />
          <label className="mt-2 flex items-center gap-2 text-sm text-navy">
            <input type="checkbox" name="moveOlderJobs" />
            Older unfinished jobs move to the new people too (leave unticked to let the people on them finish them)
          </label>
        </div>
        </div>
      </FormSection>
      </div>

      <FormSection title="Work">
        <div className={groupClass}>
          Services
          <div className="flex flex-wrap gap-x-5 gap-y-2 rounded-md border border-line px-3 py-2.5 font-normal">
            {SERVICES.map((service) => (
              <label key={service} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="services"
                  value={service}
                  defaultChecked={values?.services.includes(service)}
                />
                {SERVICE_LABELS[service]}
              </label>
            ))}
          </div>
          <FieldError state={state} name="services" />
        </div>
        <label className={labelClass}>
          Status
          <select name="status" defaultValue={values?.status ?? "ACTIVE"} className={inputClass}>
            {CLIENT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {CLIENT_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </label>
        {state && !state.ok && state.fieldErrors?.confirmOutstanding && (
          <label className="flex items-start gap-2 rounded-md border border-gold p-3 text-sm text-navy md:col-span-2">
            <input type="checkbox" name="confirmOutstanding" className="mt-1" />
            {state.fieldErrors.confirmOutstanding[0]}
          </label>
        )}
        <label className={labelClass}>
          Payment status
          {canEditPayment ? (
            <select name="paymentStatus" defaultValue={values?.paymentStatus ?? "NOT_INVOICED"} className={inputClass}>
              {PAYMENT_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {PAYMENT_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          ) : (
            <span className="py-2 font-normal text-navy">
              {PAYMENT_STATUS_LABELS[values?.paymentStatus ?? "NOT_INVOICED"]}
              <span className="block text-xs text-navy/80">Set by Admin.</span>
            </span>
          )}
          <FieldError state={state} name="paymentStatus" />
        </label>
        <div className="flex flex-wrap gap-6 text-sm text-navy md:col-span-2">
          <label className="flex items-center gap-2">
            <input type="checkbox" name="dormant" defaultChecked={values?.dormant} />
            Dormant
          </label>
          <label className="flex items-center gap-2">
            Investment holding
            <select name="investmentHolding" defaultValue={values?.investmentHolding === true ? "yes" : values?.investmentHolding === false ? "no" : ""} className={`${inputClass} !w-40`}>
              <option value="">Not recorded</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </select>
            <span className="text-xs text-navy/70">(separate from Active or Dormant)</span>
          </label>
        </div>
      </FormSection>

      <FormSection title="Secretarial firm">
        <label className={labelClass}>
          Secretarial firm (when the secretarial work is not with us)
          <input name="secretarialFirm" defaultValue={values?.secretarialFirm ?? ""} maxLength={200} placeholder="Name of the firm that does the secretarial work" className={inputClass} />
          <span className="text-xs text-navy/80">Leave empty when we do the secretarial work.</span>
          <FieldError state={state} name="secretarialFirm" />
        </label>
      </FormSection>

      <FormSection title="Audit">
        <label className={labelClass}>
          Audit by
          <select name="auditFirmId" defaultValue={values?.auditFirmId ?? ""} className={inputClass}>
            <option value="">Not applicable</option>
            {auditFirms.map((firm) => (
              <option key={firm.id} value={firm.id}>
                {firm.name}
              </option>
            ))}
          </select>
          <FieldError state={state} name="auditFirmId" />
        </label>
        <div className={groupClass}>
          Signing partners
          <div className="flex flex-wrap gap-x-5 gap-y-2 rounded-md border border-line px-3 py-2.5 font-normal">
            {people.signingPartners.map((person) => (
              <label key={person.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="signingPartnerIds"
                  value={person.id}
                  defaultChecked={values?.signingPartnerIds.includes(person.id)}
                />
                {person.name}
              </label>
            ))}
            {people.signingPartners.length === 0 && <span className="text-navy/80">No Partners yet.</span>}
          </div>
          <FieldError state={state} name="signingPartnerIds" />
        </div>
      </FormSection>

      <div className="sticky bottom-0 z-10 flex flex-col gap-2 border-t border-line bg-alabaster py-3">
      <FormMessage state={state} />
      {state && !state.ok && state.fieldErrors && (
        <p role="alert" className="rounded-md border border-navy bg-navy px-3 py-2 text-sm font-medium text-gold">
          Please fix the highlighted fields.
        </p>
      )}
      <div className="flex justify-end">
        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? "Saving…" : submitLabel}
        </button>
      </div>
      </div>
    </form>
  );
}
