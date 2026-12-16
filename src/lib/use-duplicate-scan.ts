import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { IDLE_DUPLICATE_SCAN_LIMIT, ON_DEMAND_DUPLICATE_SCAN_LIMIT } from "./bank-scale";
import { findDuplicateGroups } from "./qbank";
import { scanBankDuplicates, type DuplicateBadgeEntry, type ScanQuestionInput } from "./similarity-scan";
import type { Question } from "./types";
import type { DuplicateScanRequest, DuplicateScanResponse } from "@/workers/duplicate-scan.worker";

function structuralFingerprint(questions: readonly Question[], includeExact: boolean): string {
  // Hash core text/classification fields only so lazy diagram_data_url loading never triggers a re-scan.
  let h = 2166136261;
  const mix = (s: string | undefined | null) => {
    const str = s ?? "";
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h ^= 124;
    h = Math.imul(h, 16777619);
  };

  for (const q of questions) {
    mix(q.id);
    mix(q.content);
    mix(q.questionType);
    mix(q.classLevel);
    mix(q.subject);
    mix(q.chapter);
    mix(String(q.marks));
    if (includeExact) {
      mix(q.board);
      mix(q.figureDescription);
      mix((q.options ?? []).join("\u0000"));
      mix(q.diagramDataUrl ? "1" : "0");
    }
  }
  return `${questions.length}:${includeExact ? 1 : 0}:${h >>> 0}`;
}

export function shouldAutoRunDuplicateScan(count: number, manualRequested: boolean): {
  run: boolean;
  waitForIdle: boolean;
  deferred: boolean;
} {
  if (count <= 0) return { run: false, waitForIdle: false, deferred: false };
  if (count > ON_DEMAND_DUPLICATE_SCAN_LIMIT && !manualRequested) {
    return { run: false, waitForIdle: false, deferred: true };
  }
  return {
    run: true,
    waitForIdle: count > IDLE_DUPLICATE_SCAN_LIMIT && !manualRequested,
    deferred: false,
  };
}

export function useDuplicateScan(
  questions: readonly Question[],
  includeExactCount: boolean,
): {
  bankDuplicates: Map<string, DuplicateBadgeEntry>;
  totalRedundant: number;
  scanning: boolean;
  scanDeferred: boolean;
  triggerScan: () => void;
} {
  const [bankDuplicates, setBankDuplicates] = useState<Map<string, DuplicateBadgeEntry>>(() => new Map());
  const [totalRedundant, setTotalRedundant] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [scanDeferred, setScanDeferred] = useState(false);
  const [manualFingerprint, setManualFingerprint] = useState<string | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const seqRef = useRef(0);
  const latestQuestionsRef = useRef(questions);
  latestQuestionsRef.current = questions;

  const fingerprint = useMemo(
    () => structuralFingerprint(questions, includeExactCount),
    [questions, includeExactCount],
  );

  const triggerScan = useCallback(() => {
    setManualFingerprint(fingerprint);
  }, [fingerprint]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (typeof Worker !== "undefined" && !workerRef.current) {
      try {
        workerRef.current = new Worker(
          new URL("../workers/duplicate-scan.worker.ts", import.meta.url),
          { type: "module" },
        );
      } catch {
        workerRef.current = null;
      }
    }
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const current = latestQuestionsRef.current;
    const plan = shouldAutoRunDuplicateScan(current.length, manualFingerprint === fingerprint);

    if (!plan.run) {
      setBankDuplicates(new Map());
      setTotalRedundant(0);
      setScanning(false);
      setScanDeferred(plan.deferred);
      return;
    }

    const seq = ++seqRef.current;
    setScanDeferred(false);
    setScanning(true);

    const runScan = () => {
      const snapshot = latestQuestionsRef.current;
      const items: ScanQuestionInput[] = snapshot.map((q) => ({
        id: q.id,
        content: q.content,
        questionType: q.questionType,
        classLevel: q.classLevel,
        subject: q.subject,
        chapter: q.chapter,
      }));
      const exactScanItems: Question[] | undefined = includeExactCount ? (snapshot as Question[]) : undefined;

      const worker = workerRef.current;
      if (worker) {
        const onMessage = (event: MessageEvent<DuplicateScanResponse>) => {
          if (event.data.seq !== seqRef.current) return;
          setBankDuplicates(new Map(event.data.entries));
          setTotalRedundant(event.data.totalRedundant);
          setScanning(false);
        };
        const onError = () => {
          if (seq !== seqRef.current) return;
          const entries = scanBankDuplicates(items);
          const redundant = exactScanItems ? findDuplicateGroups(exactScanItems).totalRedundant : 0;
          setBankDuplicates(new Map(entries));
          setTotalRedundant(redundant);
          setScanning(false);
        };
        worker.onmessage = onMessage;
        worker.onerror = onError;
        const msg: DuplicateScanRequest = { seq, items, exactScanItems };
        worker.postMessage(msg);
        return;
      }

      // Non-worker fallback (runs asynchronously off the immediate render frame)
      const entries = scanBankDuplicates(items);
      const redundant = exactScanItems ? findDuplicateGroups(exactScanItems).totalRedundant : 0;
      if (seq === seqRef.current) {
        setBankDuplicates(new Map(entries));
        setTotalRedundant(redundant);
        setScanning(false);
      }
    };

    const ric = (window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    }).requestIdleCallback;
    const cic = (window as unknown as {
      cancelIdleCallback?: (handle: number) => void;
    }).cancelIdleCallback;

    if (plan.waitForIdle && typeof ric === "function") {
      const idleId = ric(runScan, { timeout: 2000 });
      return () => {
        if (typeof cic === "function") cic(idleId);
      };
    }

    const timer = window.setTimeout(runScan, plan.waitForIdle ? 600 : 120);
    return () => {
      window.clearTimeout(timer);
    };
  }, [fingerprint, includeExactCount, manualFingerprint]);

  return { bankDuplicates, totalRedundant, scanning, scanDeferred, triggerScan };
}
