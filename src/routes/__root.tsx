import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { Toaster } from "sonner";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function isDynamicImportError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return /failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module/i.test(
    msg,
  );
}

function ErrorComponent({ error, reset }: import("@tanstack/react-router").ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  const isChunkError = isDynamicImportError(error);

  useEffect(() => {
    if (isChunkError && typeof window !== "undefined") {
      try {
        const key = `examforge.chunkReload:${window.location.pathname}`;
        const last = Number(window.sessionStorage.getItem(key) || "0");
        if (!Number.isFinite(last) || Date.now() - last > 15_000) {
          window.sessionStorage.setItem(key, String(Date.now()));
          window.location.reload();
          return;
        }
      } catch {
        // Ignore sessionStorage restrictions in private/sandboxed iframes
      }
    }
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error, isChunkError]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          {isChunkError ? "Updating page modules…" : "This page didn't load"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {isChunkError
            ? "A fresh version of this module is available. Reload the page to fetch the latest bundle."
            : "Something went wrong on our end. You can try refreshing or head back home."}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              if (isChunkError && typeof window !== "undefined") {
                window.location.reload();
                return;
              }
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {isChunkError ? "Reload page" : "Try again"}
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "ExamForge Studio — Mathematics by Ved Sir" },
      {
        name: "description",
        content:
          "CBSE & ICSE question bank, AI paper ingestion, classroom slide generator, and parent practice worksheets — ExamForge Studio for Mathematics by Ved Sir.",
      },
      { property: "og:site_name", content: "ExamForge Studio — Mathematics by Ved Sir" },
      { property: "og:title", content: "ExamForge Studio — Mathematics by Ved Sir" },
      {
        property: "og:description",
        content:
          "CBSE & ICSE question bank, AI paper ingestion, classroom slides, and parent practice worksheets for Mathematics by Ved Sir.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://exam.mathematicsbyvedsir.in/" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "ExamForge Studio — Mathematics by Ved Sir" },
      {
        name: "twitter:description",
        content:
          "CBSE & ICSE question bank, AI paper ingestion, classroom slides, and parent practice worksheets for Mathematics by Ved Sir.",
      },
      {
        "script:ld+json": {
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: "ExamForge Studio — Mathematics by Ved Sir",
          alternateName: "ExamForge Studio",
          url: "https://exam.mathematicsbyvedsir.in/",
          applicationCategory: "EducationalApplication",
          operatingSystem: "All",
          description:
            "CBSE and ICSE question bank, AI paper ingestion, classroom slide generator, board exam paper designer, and parent practice worksheet portal for Mathematics by Ved Sir.",
          publisher: {
            "@type": "EducationalOrganization",
            name: "Mathematics by Ved Sir",
            url: "https://exam.mathematicsbyvedsir.in/",
          },
        },
      },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "canonical", href: "https://exam.mathematicsbyvedsir.in/" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Libre+Baskerville:wght@400;700&family=IBM+Plex+Sans:wght@400;500;600;700&display=swap",
      },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body suppressHydrationWarning>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <div className="no-print">
        <Toaster richColors position="top-right" className="no-print" />
      </div>
    </QueryClientProvider>
  );
}
