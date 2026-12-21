// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { mcpPlugin } from "@lovable.dev/mcp-js/stacks/tanstack/vite";

const isLovableSandbox =
  process.env["LOVABLE_SANDBOX"] === "1" || Boolean(process.env["DEV_SERVER__PROJECT_PATH"]);

export default defineConfig({
  vite: {
    plugins: [mcpPlugin()],
    server: {
      host: "0.0.0.0",
      port: isLovableSandbox ? 8080 : Number(process.env["PORT"]) || 3000,
      ...(isLovableSandbox ? {} : { hmr: false }),
    },
    optimizeDeps: {
      include: [
        "@google/genai",
        "@lovable.dev/cloud-auth-js",
        "@lovable.dev/mcp-js",
        "@lovable.dev/mcp-js/stacks/tanstack",
        "@radix-ui/react-accordion",
        "@radix-ui/react-alert-dialog",
        "@radix-ui/react-aspect-ratio",
        "@radix-ui/react-avatar",
        "@radix-ui/react-checkbox",
        "@radix-ui/react-collapsible",
        "@radix-ui/react-context-menu",
        "@radix-ui/react-dialog",
        "@radix-ui/react-dropdown-menu",
        "@radix-ui/react-hover-card",
        "@radix-ui/react-label",
        "@radix-ui/react-menubar",
        "@radix-ui/react-navigation-menu",
        "@radix-ui/react-popover",
        "@radix-ui/react-progress",
        "@radix-ui/react-radio-group",
        "@radix-ui/react-scroll-area",
        "@radix-ui/react-select",
        "@radix-ui/react-separator",
        "@radix-ui/react-slider",
        "@radix-ui/react-slot",
        "@radix-ui/react-switch",
        "@radix-ui/react-tabs",
        "@radix-ui/react-toggle",
        "@radix-ui/react-toggle-group",
        "@radix-ui/react-tooltip",
        "@supabase/supabase-js",
        "@tanstack/history",
        "@tanstack/react-query",
        "@tanstack/react-router > @tanstack/react-store",
        "@tanstack/router-core",
        "@tanstack/router-core/isServer",
        "@tanstack/router-core/ssr/client",
        "@tanstack/router-core/ssr/server",
        "class-variance-authority",
        "clsx",
        "cmdk",
        "docx",
        "docx/math",
        "embla-carousel-react",
        "h3-v2",
        "input-otp",
        "katex",
        "lucide-react",
        "pptxgenjs",
        "react-day-picker",
        "react-hook-form",
        "react-resizable-panels",
        "recharts",
        "seroval",
        "sonner",
        "tailwind-merge",
        "use-webmcp-tool",
        "vaul",
        "zod",
      ],
    },
    environments: {
      client: {
        optimizeDeps: {
          entries: [
            "src/router.tsx",
            "src/routes/**/*.tsx",
            "src/components/**/*.tsx",
          ],
        },
      },
    },
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
