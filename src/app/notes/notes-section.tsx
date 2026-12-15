import { Card } from "@/components/ui";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/format";
import { addInternalNoteAction } from "./actions";
import { NoteForm } from "./note-form";

// Internal notes for a client, or for one of its jobs. Callers check that the
// viewer can see the client first.
export async function NotesSection({ clientId, jobId }: { clientId: string; jobId?: string }) {
  const notes = await db.internalNote.findMany({
    where: jobId ? { jobId } : { clientId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    include: { author: { select: { name: true } }, job: { select: { year: true } } },
  });

  return (
    <Card title="Internal notes" className="max-w-5xl">
      <p className="text-sm text-navy/70">For staff only. Notes cannot be edited or deleted.</p>
      <NoteForm action={addInternalNoteAction.bind(null, clientId, jobId ?? null)} />
      {notes.length === 0 && <p className="text-sm text-navy/70">No notes yet.</p>}
      <ul className="flex flex-col gap-3">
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
