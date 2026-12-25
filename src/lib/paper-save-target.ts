/** Titles are labels, never identities: only an explicitly active paper may be updated. */
export function paperSaveTarget(activeId: string | null, createId: () => string) {
  return { id: activeId ?? createId(), isNew: activeId === null };
}

export interface DraftEpochState {
  epoch: number;
}

/** Monotonically advances the draft epoch whenever switching, clearing, or deleting drafts. */
export function advanceDraftEpoch(state: DraftEpochState): number {
  state.epoch += 1;
  return state.epoch;
}

/** Returns true only while a queued or async write still belongs to the active draft epoch. */
export function isDraftWriteCurrent(state: DraftEpochState, capturedEpoch: number): boolean {
  return state.epoch === capturedEpoch;
}

/** Resolves save target strictly from active paper ID (or forces a new ID for Save as Copy). */
export function resolveSaveOperationTarget(params: {
  activePaperId: string | null;
  saveAsCopy: boolean;
  createId: () => string;
}): { id: string; isNew: boolean } {
  return paperSaveTarget(params.saveAsCopy ? null : params.activePaperId, params.createId);
}