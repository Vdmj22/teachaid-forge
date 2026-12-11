import { findDuplicateGroups } from "@/lib/qbank";
import { scanBankDuplicates, type DuplicateBadgeEntry, type ScanQuestionInput } from "@/lib/similarity-scan";
import type { Question } from "@/lib/types";

export interface DuplicateScanRequest {
  seq: number;
  items: ScanQuestionInput[];
  exactScanItems?: Question[] | undefined;
}

export interface DuplicateScanResponse {
  seq: number;
  entries: Array<[string, DuplicateBadgeEntry]>;
  totalRedundant: number;
}

self.onmessage = (event: MessageEvent<DuplicateScanRequest>) => {
  const { seq, items, exactScanItems } = event.data;
  try {
    const entries = scanBankDuplicates(items);
    const totalRedundant = exactScanItems ? findDuplicateGroups(exactScanItems).totalRedundant : 0;
    const response: DuplicateScanResponse = { seq, entries, totalRedundant };
    self.postMessage(response);
  } catch (error) {
    console.error("duplicate-scan.worker failed:", error);
    self.postMessage({ seq, entries: [], totalRedundant: 0 } satisfies DuplicateScanResponse);
  }
};
