export interface McpMember { role: string; status: string; can_bank: boolean; subjects: string[] }
export function canReadBank(member: McpMember): boolean {
  return member.status === "active" && (member.role === "admin" || (member.role === "teacher" && member.can_bank));
}
export function canReadPapers(member: McpMember): boolean {
  return member.status === "active" && ["admin", "teacher"].includes(member.role);
}
export function restrictPaperOwner(member: McpMember): boolean { return member.role !== "admin"; }
