import { StatusPill } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { addRemarkAction, requestRemarkAction } from "./actions";
import { AskForUpdateButton, RemarkForm } from "./remark-forms";

export type RemarkView = {
  clientId: string;
  latest: { body: string; createdAt: Date; author: { name: string } } | null;
  asked: { createdAt: Date; requestedBy: { name: string } } | null;
  canAsk: boolean;
  canWrite: boolean;
};

// The latest remark on a client, with the buttons the viewer may use.
export function RemarkBlock({ clientId, latest, asked, canAsk, canWrite }: RemarkView) {
  return (
    <div className="flex flex-col items-start gap-2 text-sm text-navy">
      {asked && (
        <StatusPill tone="gold" wrap>
          {asked.requestedBy.name} asked for an update, {formatDateTime(asked.createdAt)}
        </StatusPill>
      )}
      {latest ? (
        <div>
          <p className="whitespace-pre-wrap">{latest.body}</p>
          <p className="text-xs text-navy/80">
            {latest.author.name}, {formatDateTime(latest.createdAt)}
          </p>
        </div>
      ) : (
        <p className="text-navy/80">No remark yet.</p>
      )}
      {canWrite && <RemarkForm action={addRemarkAction.bind(null, clientId)} />}
      {canAsk && !asked && <AskForUpdateButton action={requestRemarkAction.bind(null, clientId)} />}
    </div>
  );
}

// What to read with a client for the block above.
export const remarkInclude = {
  remarks: { orderBy: { createdAt: "desc" }, take: 1, select: { body: true, createdAt: true, author: { select: { name: true } } } },
  remarkRequests: { where: { answeredAt: null }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true, requestedBy: { select: { name: true } } } },
} as const;
