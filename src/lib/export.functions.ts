import { createServerFn } from "@tanstack/react-start";
import { DocxInput } from "./export-docx.schema";

export const exportDocx = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => DocxInput.parse(input))
  .handler(async ({ data }) => {
    const { buildDocx } = await import("./export-docx.server");
    return buildDocx(data);
  });
