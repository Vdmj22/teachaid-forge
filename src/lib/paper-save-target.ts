/** Titles are labels, never identities: only an explicitly active paper may be updated. */
export function paperSaveTarget(activeId: string | null, createId: () => string) {
  return { id: activeId ?? createId(), isNew: activeId === null };
}