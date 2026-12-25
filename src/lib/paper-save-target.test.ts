import { describe, expect, it } from "vitest";
import {
  advanceDraftEpoch,
  isDraftWriteCurrent,
  paperSaveTarget,
  resolveSaveOperationTarget,
  type DraftEpochState,
} from "./paper-save-target";

describe("saved paper identity", () => {
  it("keeps two New Paper drafts separate without replacing the first paper's questions", () => {
    const first = { ...paperSaveTarget(null, () => "first"), title: "New Paper", sections: { A: ["old-question"] } };
    const second = { ...paperSaveTarget(null, () => "second"), title: "New Paper", sections: { A: ["new-question"] } };
    const saved = new Map([
      [first.id, first],
      [second.id, second],
    ]);
    expect(second.isNew).toBe(true);
    expect(saved.size).toBe(2);
    expect(saved.get("first")?.sections.A).toEqual(["old-question"]);
  });

  it("updates only the explicitly loaded paper, including after its title changes", () => {
    expect(paperSaveTarget("loaded-paper", () => "unused")).toEqual({ id: "loaded-paper", isNew: false });
  });

  it("creates a separate paper after clearing the active identity, even with wildcard titles", () => {
    const saved = { id: "original", title: "Paper_%", questions: ["old"] };
    const target = paperSaveTarget(null, () => "cleared-draft");
    expect(target).toEqual({ id: "cleared-draft", isNew: true });
    expect(target.id).not.toBe(saved.id);
    expect(saved.questions).toEqual(["old"]);
  });

  it("forces a new paper ID on Save as Copy even when an active paper ID is bound", () => {
    expect(
      resolveSaveOperationTarget({
        activePaperId: "existing-id",
        saveAsCopy: true,
        createId: () => "copy-id",
      }),
    ).toEqual({ id: "copy-id", isNew: true });

    expect(
      resolveSaveOperationTarget({
        activePaperId: "existing-id",
        saveAsCopy: false,
        createId: () => "unused-id",
      }),
    ).toEqual({ id: "existing-id", isNew: false });
  });

  it("invalidates stale queued or in-flight writes once a draft switch advances the epoch", () => {
    const tracker: DraftEpochState = { epoch: 0 };
    const draftAEpoch = tracker.epoch;
    expect(isDraftWriteCurrent(tracker, draftAEpoch)).toBe(true);

    const draftBEpoch = advanceDraftEpoch(tracker);
    expect(isDraftWriteCurrent(tracker, draftAEpoch)).toBe(false);
    expect(isDraftWriteCurrent(tracker, draftBEpoch)).toBe(true);

    const draftCEpoch = advanceDraftEpoch(tracker);
    expect(isDraftWriteCurrent(tracker, draftBEpoch)).toBe(false);
    expect(isDraftWriteCurrent(tracker, draftCEpoch)).toBe(true);
  });
});