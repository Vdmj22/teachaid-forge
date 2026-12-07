import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callerSchool } from "../supabase";
import { canReadPapers, restrictPaperOwner } from "../access";
export default defineTool({
  name: "list_saved_papers", title: "List saved papers",
  description: "List cloud-saved papers: teachers see their own papers, school admins see school papers; device-only guest drafts are excluded.",
  inputSchema: { limit: z.number().int().min(1).max(50).default(20).describe("Maximum number of papers to return, up to 50.") },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ limit }, ctx) => {
    const { db, member, userId } = await callerSchool(ctx);
    if (!canReadPapers(member)) throw new ToolError("Saved-paper access requires an approved teacher or admin account.");
    let request = db.from("saved_papers").select("id,title,kind,updated_at").eq("school_id", member.school_id);
    if (restrictPaperOwner(member)) request = request.eq("created_by", userId);
    const { data, error } = await request.order("updated_at", { ascending: false }).limit(limit).abortSignal(ctx.signal);
    if (error) throw new ToolError("Saved papers could not be loaded.");
    return { content: [{ type: "text", text: JSON.stringify({ papers: data ?? [] }) }] };
  },
});
