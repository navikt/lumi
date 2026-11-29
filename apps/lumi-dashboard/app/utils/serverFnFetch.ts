/**
 * A server function call that failed with an HTTP status before the server
 * function answered, as when the dashboard's CSRF check refuses the request
 * or a proxy answers with an error page. Only the status is kept: the body
 * is not read, so a slow or broken body cannot delay or hide the status.
 */
export class ServerFnHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ServerFnHttpError";
    this.status = status;
  }
}

/** Keeps the HTTP status when a proxy answers a failed server function call. */
export const fetchKeepingStatus: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  if (response.ok || isStartResponse(response)) return response;
  void response.body?.cancel().catch(() => {});
  throw new ServerFnHttpError(response.status, `HTTP ${response.status}`);
};

function isStartResponse({ status, headers }: Response) {
  return (
    headers.has("x-tss-serialized") ||
    headers.has("x-tss-raw") ||
    // Start sends notFound() as plain JSON with status 404.
    (status === 404 &&
      (headers.get("content-type") ?? "").includes("application/json"))
  );
}
