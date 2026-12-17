import { Card } from "@/components/ui";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/format";
import { addInternalNoteAction } from "./actions";
import { NoteForm } from "./note-form";

// Internal notes for a client, or for one of its jobs. Every member of staff can
// read them; only people who can work on the client add notes (`canAdd`), and the
// service checks that again.
export async function NotesSection({
  clientId,
  jobId,
  taxJobId,
  canAdd = true,
}: {
  clientId: string;
  jobId?: string;
  // Notes written here are tied to this tax job; all the client's notes are still listed.
  taxJobId?: string;
  canAdd?: boolean;
}) {
  const notes = await db.internalNote.findMany({
    where: jobId ? { jobId } : { clientId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    include: { author: { select: { name: true } }, job: { select: { year: true } } },
  });

  return (
    <Card title="Internal notes" className="max-w-5xl">
      <p className="text-sm text-navy/70">
        For staff only. Notes cannot be edited or deleted.{!canAdd && " Only the client’s team can add notes."}
      </p>
      {canAdd && <NoteForm action={addInternalNoteAction.bind(null, clientId, jobId ?? null, taxJobId ?? null)} />}
      {notes.length === 0 && <p className="text-sm text-navy/70">No notes yet.</p>}
      <ul className="flex max-h-72 flex-col gap-3 overflow-y-auto">
        {notes.map((note) => (
          <li key={note.id} className="rounded-md border border-line bg-alabaster p-3 text-sm">
            <p className="text-xs text-navy/60">
              {note.author.name} · {formatDateTime(note.createdAt)}
              {!jobId && note.job && ` · FY ${note.job.year} audit`}
            </p>
            <p className="whitespace-pre-wrap pt-1 text-navy">{note.body}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}
