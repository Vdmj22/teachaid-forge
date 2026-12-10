import { createServerFn } from "@tanstack/react-start";
import { DocxInput } from "./export-docx.schema";

export const exportDocx = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => DocxInput.parse(input))
  .handler(async ({ data }) => {
    const [{ buildDocx }, { enforceRateLimit }] = await Promise.all([
      import("./export-docx.server"),
      import("./rate-limit.server"),
    ]);
    enforceRateLimit("export:docx", 40, 10 * 60_000);
    return buildDocx(data);
  });
