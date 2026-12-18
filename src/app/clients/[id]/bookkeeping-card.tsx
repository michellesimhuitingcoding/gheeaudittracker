import { addBookkeepingBillAction, removeBookkeepingBillAction, saveBookkeeperAction, updateBookkeepingBillAction } from "@/app/bookkeeping-actions";
import { TimesheetLockButton } from "@/app/jobs/job-forms";
import { Card, DataTable } from "@/components/ui";
import type { Role } from "@/generated/prisma/enums";
import { BOOKKEEPING_BILLER, CATEGORY_LABELS, canEditBookkeeping, canSeeBookkeepingBills } from "@/lib/bookkeeping/service";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/deadlines";
import { formatRinggit } from "@/lib/timecost/timecost";
import { BookkeeperForm, BookkeepingBillForm } from "./bookkeeping-forms";

type Company = { id: string; managerId: string | null; partnerId: string | null; bookkeeperName: string | null; bookkeeperPhone: string | null };

// Who does the bookkeeping is for everyone. Bills are recorded here but issued outside Ghee Space.
export async function BookkeepingCard({ client, viewer }: { client: Company; viewer: { id: string; role: Role } }) {
  const edit = canEditBookkeeping(viewer, client);
  const seeBills = canSeeBookkeepingBills(viewer, client);
  const bills = seeBills ? await db.bookkeepingBill.findMany({ where: { clientId: client.id }, orderBy: { billedOn: "desc" } }) : [];

  return (
    <Card title="Bookkeeping">
      <p className="mb-3 text-sm text-navy">
        {client.bookkeeperName ? (
          <>
            Handled by <strong>{client.bookkeeperName}</strong>
            {client.bookkeeperPhone ? ` · ${client.bookkeeperPhone}` : ""}
          </>
        ) : (
          <span className="text-navy/80">Nobody is named for the bookkeeping.</span>
        )}
      </p>
      {edit && <BookkeeperForm action={saveBookkeeperAction.bind(null, client.id)} name={client.bookkeeperName ?? ""} phone={client.bookkeeperPhone ?? ""} />}
      {seeBills && (
        <div className="mt-5 flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-navy">Bills agreed by quotation</h3>
          <p className="text-xs text-navy/80">Issued by {BOOKKEEPING_BILLER}, outside Ghee Space. Recorded here only; never part of the audit or tax bill.</p>
          {bills.length === 0 && <p className="text-sm text-navy/80">None recorded.</p>}
          {bills.length > 0 && (
            <DataTable>
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Invoice date</th>
                  <th>Invoice no.</th>
                  <th>Amount</th>
                  <th>Note</th>
                  {edit && <th />}
                </tr>
              </thead>
              <tbody>
                {bills.map((bill) => (
                  <tr key={bill.id}>
                    <td>{CATEGORY_LABELS[bill.category]}</td>
                    <td>{formatDate(bill.billedOn)}</td>
                    <td>{bill.invoiceNo}</td>
                    <td>{formatRinggit(Number(bill.amount))}</td>
                    <td>{bill.note ?? "—"}</td>
                    {edit && (
                      <td>
                        <details>
                          <summary className="cursor-pointer text-sm underline">Edit</summary>
                          <div className="flex flex-col gap-3 pt-3">
                            <BookkeepingBillForm
                              action={updateBookkeepingBillAction.bind(null, client.id, bill.id)}
                              defaults={{ category: bill.category, billedOn: bill.billedOn.toISOString().slice(0, 10), amount: Number(bill.amount).toFixed(2), invoiceNo: bill.invoiceNo, note: bill.note ?? "" }}
                              submitLabel="Save"
                            />
                            <TimesheetLockButton action={removeBookkeepingBillAction.bind(null, client.id, bill.id)} label="Remove this bill" />
                          </div>
                        </details>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </DataTable>
          )}
          {edit && (
            <details>
              <summary className="cursor-pointer text-sm font-medium text-navy underline">Record a bill</summary>
              <div className="pt-3">
                <BookkeepingBillForm action={addBookkeepingBillAction.bind(null, client.id)} submitLabel="Record bill" />
              </div>
            </details>
          )}
        </div>
      )}
    </Card>
  );
}
