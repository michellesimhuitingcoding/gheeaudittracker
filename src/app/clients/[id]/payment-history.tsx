import { paymentHistory } from "@/lib/clients/payment-history";
import { formatDateTime } from "@/lib/format";

// Who changed the payment status, when, and from what, taken from the audit log.
export async function PaymentHistory({ clientId }: { clientId: string }) {
  const changes = await paymentHistory(clientId);
  if (changes.length === 0) return null;
  return (
    <div className="flex flex-col sm:col-span-2">
      <dt className="text-xs text-navy/60">Payment status history</dt>
      <dd className="text-sm text-navy">
        <ul className="flex flex-col gap-0.5">
          {changes.map((row) => (
            <li key={row.at.toISOString()}>
              {formatDateTime(row.at)} · {row.from} → <span className="font-semibold">{row.to}</span> · {row.by}
            </li>
          ))}
        </ul>
      </dd>
    </div>
  );
}
