import type { SchoolRole } from "./school";

export function loginHome(role: SchoolRole | null, portal: SchoolRole): "/school" | "/designer" | "/dashboard" {
  const effectiveRole = role ?? portal;
  return effectiveRole === "admin" ? "/school" : effectiveRole === "parent" ? "/designer" : "/dashboard";
}

export function ownPaperSummary<T extends { created_by: string; kind: string }>(rows: T[], userId: string) {
  const papers = rows.filter((row) => row.created_by === userId);
  return {
    papers,
    paperCount: papers.filter((row) => row.kind !== "worksheet").length,
    worksheetCount: papers.filter((row) => row.kind === "worksheet").length,
  };
}