import { expect, it } from "vitest";
import { oauthReturnPath } from "./oauth-return-path";
it("preserves the full local consent URL", () => { expect(oauthReturnPath("/.lovable/oauth/consent?authorization_id=example#decision")).toBe("/.lovable/oauth/consent?authorization_id=example#decision"); });
it("rejects external redirects", () => { for (const path of ["//outside.invalid", "/\\outside.invalid", "https://outside.invalid", "/\ninvalid", null]) expect(oauthReturnPath(path)).toBe("/"); });
