import { LumiSurveyHttpError } from "./httpError.js";
import type { LumiSurveyEndpoint, LumiSurveyTransport } from "./types";

const DOCS_URL =
  "https://navikt.github.io/lumi/kom-i-gang/konfigurer-survey#send-svarene";

export type EndpointResolution =
  | { ok: true; url: string }
  | { ok: false; problem: string };

/** True when `transport` is an object with its own `submit` function. */
export function isCustomTransport(
  transport: unknown,
): transport is LumiSurveyTransport {
  return (
    typeof transport === "object" &&
    transport !== null &&
    typeof (transport as Partial<LumiSurveyTransport>).submit === "function"
  );
}

/**
 * True when `transport` is the plain `{ endpoint }` form rather than an object
 * with its own `submit`. A `submit` function always wins.
 */
export function isEndpointTransport(
  transport: unknown,
): transport is LumiSurveyEndpoint {
  return (
    typeof transport === "object" &&
    transport !== null &&
    !isCustomTransport(transport)
  );
}

/**
 * Why `transport` has neither form, or undefined when it has one. A string or
 * a function is an easy mistake that would otherwise only fail on submit.
 */
export function describeTransportShape(transport: unknown): string | undefined {
  if (transport == null) {
    return "transport is missing";
  }
  if (isCustomTransport(transport) || isEndpointTransport(transport)) {
    return undefined;
  }
  return `transport must be { endpoint: "/path" } or an object with a submit function, got a ${typeof transport}`;
}

/**
 * Checks that `endpoint` is a path or URL on the page's own origin. The
 * payload contains free text and context, so it must never go to another
 * origin, for example a cluster-internal Lumi API address from config.
 * During server rendering only the form of the value is checked.
 */
export function resolveEndpoint(endpoint: unknown): EndpointResolution {
  if (typeof endpoint !== "string" || endpoint.trim() === "") {
    return {
      ok: false,
      problem: "endpoint must be a non-empty string",
    };
  }

  const value = endpoint.trim();
  const isRootPath = value.startsWith("/") && !value.startsWith("//");
  const isAbsoluteUrl = /^https?:\/\//i.test(value);
  if (!isRootPath && !isAbsoluteUrl) {
    return {
      ok: false,
      problem: 'endpoint must start with "/" or be a URL on the same origin',
    };
  }

  if (typeof window === "undefined" || typeof document === "undefined") {
    return { ok: true, url: value };
  }

  let url: URL;
  try {
    url = new URL(value, document.baseURI);
  } catch {
    return { ok: false, problem: "endpoint is not a valid URL" };
  }
  if (url.origin !== window.location.origin) {
    return {
      ok: false,
      problem:
        "endpoint is not on the page's own origin. Send the answers to the app's own backend, which forwards them to Lumi API",
    };
  }

  return { ok: true, url: url.href };
}

/** Error message for a dock without a usable transport. */
export function describeMissingTransport(problem: string): string {
  return `[Lumi] The survey is not shown: ${problem}. See ${DOCS_URL}`;
}

/**
 * The transport behind `transport={{ endpoint }}`. It POSTs the transport
 * payload as JSON to the app's own backend and treats only a real 2xx answer
 * from that backend as success.
 */
export function createEndpointTransport(url: string): LumiSurveyTransport {
  return {
    async submit({ transportPayload }, options) {
      const response = await globalThis.fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(transportPayload),
        signal: options?.signal ?? null,
        credentials: "same-origin",
        mode: "same-origin",
        // A followed redirect, for example to a login page, could end in a
        // 200 page and show the receipt while the answers are lost. A
        // redirect that only adds a trailing slash fails too, so the endpoint
        // must be the exact path of the route.
        redirect: "manual",
      });

      if (response.type === "opaqueredirect") {
        const reason =
          "The endpoint redirected instead of answering. The login may have expired, or the path differs from the route, for example in the base path or a trailing slash.";
        throw failure(
          new LumiSurveyHttpError(0, { message: `Lumi: ${reason}` }),
          reason,
        );
      }
      if (!response.ok) {
        throw failure(
          LumiSurveyHttpError.fromResponse(response),
          "The endpoint returned an unsuccessful response.",
        );
      }
      const contentType = response.headers.get("Content-Type") ?? "";
      if (contentType.toLowerCase().includes("text/html")) {
        const reason =
          "The endpoint answered with a web page, not the backend route. Check the path and the base path.";
        throw failure(
          new LumiSurveyHttpError(response.status, {
            message: `Lumi: ${reason}`,
          }),
          reason,
        );
      }
    },
  };
}

function failure(
  error: LumiSurveyHttpError,
  reason: string,
): LumiSurveyHttpError {
  // Log only the status and a fixed reason. The URL and payload can contain
  // personal data.
  console.error(
    `[Lumi] Sending the survey failed with status ${error.status}: ${reason}`,
  );
  return error;
}
