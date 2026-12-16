import { trace } from "@opentelemetry/api";

// A reload of a filtered page can include search text. The HTTP agent
// starts its span before the request reaches the router. Cover both HTTP
// convention versions and keep the path for diagnostics.
export function stripTraceQuery(request: Request) {
  const span = trace.getActiveSpan();
  if (!span || !request.url.includes("?")) return;
  const { origin, pathname } = new URL(request.url);
  span.setAttributes({
    "http.url": origin + pathname,
    "http.target": pathname,
    "url.full": origin + pathname,
    "url.original": pathname,
    "url.query": "",
  });
}
