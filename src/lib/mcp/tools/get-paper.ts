import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callerSchool } from "../supabase";
import { canReadPapers, restrictPaperOwner } from "../access";
export default defineTool({
  name: "get_saved_paper", title: "Read saved paper",
  description: "Read the full format and question references of an accessible cloud-saved paper without changing it.",
  inputSchema: { id: z.string().uuid().describe("Paper ID returned by list_saved_papers.") },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ id }, ctx) => {
    const { db, member, userId } = await callerSchool(ctx);
    if (!canReadPapers(member)) throw new ToolError("Saved-paper access requires an approved teacher or admin account.");
    let request = db.from("saved_papers").select("id,title,kind,config,sections,updated_at").eq("school_id", member.school_id).eq("id", id);
    if (restrictPaperOwner(member)) request = request.eq("created_by", userId);
    const { data, error } = await request.abortSignal(ctx.signal).maybeSingle();
    if (error || !data) throw new ToolError("Paper not found or access is not permitted.");
    return { content: [{ type: "text", text: JSON.stringify({ paper: data }) }] };
  },
});
