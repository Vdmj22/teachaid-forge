import { defineTool, ToolError } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { callerSchool } from "../supabase";
import { canReadBank } from "../access";
export default defineTool({
  name: "search_questions", title: "Search question bank",
  description: "Find school questions by text, subject, class or board, respecting approved membership and assigned subjects.",
  inputSchema: {
    query: z.string().max(200).optional().describe("Text to find in a question."),
    subject: z.string().max(120).optional().describe("Exact subject name."),
    classLevel: z.string().max(60).optional().describe("Exact class label."),
    board: z.string().max(60).optional().describe("Exact board or exam name; omit for all boards."),
    limit: z.number().int().min(1).max(25).default(10).describe("Maximum results, up to 25."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (args, ctx) => {
    const { db, member } = await callerSchool(ctx);
    if (!canReadBank(member)) throw new ToolError("Your school has not granted question-bank access.");
    let request = db.from("questions").select("id,content,options,answer,solution,board,class_level,subject,chapter,year,marks,question_type,figure_description").eq("school_id", member.school_id);
    if (member.role !== "admin" && member.subjects.length) request = request.in("subject", member.subjects);
    if (args.query) request = request.ilike("content", `%${args.query.replace(/[\\%_]/g, "\\$&")}%`);
    if (args.subject) request = request.eq("subject", args.subject);
    if (args.classLevel) request = request.eq("class_level", args.classLevel);
    if (args.board) request = request.eq("board", args.board);
    const { data, error } = await request.order("created_at", { ascending: false }).limit(args.limit).abortSignal(ctx.signal);
    if (error) throw new ToolError("Questions could not be loaded. Please try again.");
    const questions = (data ?? []).map(q => ({ id:q.id,content:q.content,options:q.options,answer:q.answer,solution:q.solution,board:q.board,classLevel:q.class_level,subject:q.subject,chapter:q.chapter,year:q.year,marks:q.marks,questionType:q.question_type,figureDescription:q.figure_description }));
    return { content: [{ type: "text", text: JSON.stringify({ questions }) }] };
  },
});
