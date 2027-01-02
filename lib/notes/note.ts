export const NOTE_TYPES = ["NOTE", "IDEA", "MEETING", "REFERENCE", "JOURNAL"] as const;
export type NoteType = (typeof NOTE_TYPES)[number];

export type NoteInput = { title: string; body: string; noteType: NoteType };

export function validateNoteInput(input: {
  title: string;
  body?: string;
  noteType: string;
}): { ok: true; value: NoteInput } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const title = input.title.trim();
  const body = (input.body ?? "").trim();

  if (title.length < 2 || title.length > 200) {
    errors.push("Note title must be between 2 and 200 characters.");
  }
  if (body.length > 20000) {
    errors.push("Note body must be 20000 characters or fewer.");
  }
  if (!NOTE_TYPES.includes(input.noteType as NoteType)) {
    errors.push("Choose a valid note type.");
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: { title, body, noteType: input.noteType as NoteType } };
}

function normalize(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** Accent-insensitive search across title and body, all words must match. */
export function matchesNoteQuery(
  note: { title: string; plainText: string | null },
  query: string,
): boolean {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = normalize(`${note.title}\n${note.plainText ?? ""}`);
  return words.every((word) => haystack.includes(word));
}
