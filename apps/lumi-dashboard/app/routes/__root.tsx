// Import Aksel and global styles as regular CSS so they are emitted as manifest assets.
import "@navikt/ds-css";
import "@navikt/lumi-survey/styles.css";
import integrity from "virtual:lumi-integrity";
import { Theme } from "@navikt/ds-react/Theme";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  Asset,
  createRootRoute,
  Scripts,
  useRouter,
  useTags,
} from "@tanstack/react-router";
import type * as React from "react";
import { useState } from "react";
import lumiLogo from "~/assets/lumi.png";
import { ErrorComponent } from "~/components/shared/ErrorComponent";
import { NotFoundComponent } from "~/components/shared/NotFoundComponent";
import { THEME_INIT_SCRIPT } from "~/config/themeInit";
import { ThemeProvider } from "~/context/ThemeContext";
import { BrowserRouteTracker } from "~/observability/BrowserRouteTracker";
import { fetchBrowserObservabilityMetaServerFn } from "~/server/browserObservabilityConfig";
import { fetchDashboardEnvironmentServerFn } from "~/server/dashboardEnvironment";
import "~/styles/global.css";
import { redirectToDashboardTeam } from "~/utils/dashboardTeam";
import { createDashboardQueryClient } from "~/utils/queryClient";

export const Route = createRootRoute({
  // Runs before the dashboard routes' own beforeLoad, so their data queries
  // start with the team already in the address.
  beforeLoad: ({ location }) => redirectToDashboardTeam(location),
  loader: async () => {
    const [observabilityMeta, environment] = await Promise.all([
      fetchBrowserObservabilityMetaServerFn(),
      fetchDashboardEnvironmentServerFn(),
    ]);
    return { observabilityMeta, environment };
  },
  staleTime: Number.POSITIVE_INFINITY,
  head: ({ loaderData }) => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "robots", content: "noindex" },
      { title: "Lumi Dashboard" },
      {
        name: "description",
        content: "Analytics dashboard for Lumi feedback and surveys.",
      },
      ...(loaderData?.observabilityMeta ?? []),
    ],
    links: [
      {
        rel: "icon",
        type: "image/png",
        href: lumiLogo,
      },
    ],
  }),
  // The shell wraps the root's error and not-found components as well as its
  // content, so the page keeps its language, title, theme and providers when
  // the root fails. Without a component of its own, the root renders the
  // matched child route.
  shellComponent: RootShell,
  errorComponent: ErrorComponent,
  notFoundComponent: NotFoundComponent,
});

function RootShell({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(createDashboardQueryClient);

  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <RootDocument>
          <BrowserRouteTracker />
          {children}
        </RootDocument>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

declare global {
  interface Window {
    __theme?: "light" | "dark";
  }
}

// TanStack's default HeadContent omits integrity on module preloads.
// Use the same route tags and nonce, with a digest for every script and style.
function DocumentHead() {
  const tags = useTags();
  const nonce = useRouter().options.ssr?.nonce;
  return (
    <>
      {integrity && (
        <script
          nonce={nonce}
          id="lumi-integrity"
          type="importmap"
          suppressHydrationWarning
          // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON from the build, escaped for script data.
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({ integrity }).replaceAll("<", "\\u003c"),
          }}
        />
      )}
      {tags.map((tag) => {
        const attrs = tag.attrs;
        if (
          integrity &&
          tag.tag === "link" &&
          attrs?.href &&
          (attrs.rel === "stylesheet" || attrs.rel === "modulepreload")
        ) {
          const hash = integrity[String(attrs.href)];
          if (!hash) throw new Error("Missing integrity for " + attrs.href);
          return (
            <Asset
              key={String(attrs.href)}
              {...tag}
              attrs={{ ...attrs, crossOrigin: "anonymous", integrity: hash }}
              nonce={nonce}
            />
          );
        }
        return <Asset key={JSON.stringify(tag)} {...tag} nonce={nonce} />;
      })}
    </>
  );
}

// The document does not read the theme. A value that changed after hydration
// would reach the routes before React had hydrated them (see
// context/ThemeContext.tsx). Aksel takes its tokens from the "dark" class on
// <html>, and ThemeProvider adds the theme class to .app-theme-root.
function RootDocument({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const isServerRender = typeof document === "undefined";
  const nonce = isServerRender ? router.options.ssr?.nonce : undefined;

  return (
    <html lang="no" suppressHydrationWarning>
      <head>
        {/* DocumentHead renders <meta property="csp-nonce"> from router.options.ssr.nonce. */}
        <script
          nonce={nonce}
          suppressHydrationWarning
          // biome-ignore lint/security/noDangerouslySetInnerHtml: Needed for theme init
          dangerouslySetInnerHTML={{
            __html: THEME_INIT_SCRIPT,
          }}
        />
        <DocumentHead />
      </head>
      <body>
        <Theme hasBackground={false} className="app-theme-root">
          {children}
        </Theme>
        <Scripts />
      </body>
    </html>
  );
}
