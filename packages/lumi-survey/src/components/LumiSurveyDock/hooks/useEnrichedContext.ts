import { useEffect, useMemo, useState } from "react";
import type { LumiSurveyContext } from "../../../core/types.js";
import {
  classifyDeviceTypeByViewport,
  detectDeviceType,
} from "./deviceDetection.js";

const LUMI_SURVEY_NAVIGATION_EVENT = "lumi-survey:navigation";

let historyPatched = false;

function ensureHistoryPatched(): void {
  if (historyPatched) return;
  if (typeof window === "undefined") return;

  historyPatched = true;

  const notify = () => {
    window.dispatchEvent(new Event(LUMI_SURVEY_NAVIGATION_EVENT));
  };

  type PushState = History["pushState"];
  type ReplaceState = History["replaceState"];

  const originalPushState: PushState = window.history.pushState.bind(
    window.history,
  );
  window.history.pushState = (
    ...args: Parameters<PushState>
  ): ReturnType<PushState> => {
    const result = originalPushState(...args);
    notify();
    return result;
  };

  const originalReplaceState: ReplaceState = window.history.replaceState.bind(
    window.history,
  );
  window.history.replaceState = (
    ...args: Parameters<ReplaceState>
  ): ReturnType<ReplaceState> => {
    const result = originalReplaceState(...args);
    notify();
    return result;
  };
}

export interface EnrichedContextOptions {
  /** Opt-in: auto-collect current pathname from the browser. */
  collectLocation?: boolean;
  /**
   * Report this viewport (and the deviceType derived from it) instead of
   * the real window. For embedded previews that simulate a page.
   */
  simulatedViewport?: { width: number; height: number };
  surveyWindow?: Window;
}

/**
 * Hook that enriches user-provided context with auto-collected browser data.
 * Note: This hook is client-only - the widget is never server-rendered.
 *
 * @param userContext - Optional user-provided context (app, tags, debug)
 * @returns Enriched context with system fields (viewport, deviceType, userAgent, screenResolution)
 */
export function useEnrichedContext(
  userContext?: LumiSurveyContext,
  options?: EnrichedContextOptions,
): LumiSurveyContext {
  const shouldCollectLocation = options?.collectLocation ?? false;
  const isBrowser = typeof window !== "undefined";
  const surveyWindow =
    options?.surveyWindow ?? (isBrowser ? window : undefined);

  const [location, setLocation] = useState(() => {
    if (!shouldCollectLocation) return { pathname: undefined };
    if (!isBrowser) return { pathname: undefined };
    return {
      pathname: window.location.pathname,
    };
  });

  const simulatedViewport = options?.simulatedViewport;
  const hasSimulatedViewport = simulatedViewport !== undefined;
  const [measuredViewport, setMeasuredViewport] = useState(() => ({
    width: surveyWindow?.innerWidth ?? 0,
    height: surveyWindow?.innerHeight ?? 0,
  }));
  const viewport = simulatedViewport ?? measuredViewport;

  useEffect(() => {
    if (!isBrowser) return;
    if (!shouldCollectLocation) return;
    ensureHistoryPatched();

    const updateLocation = () => {
      setLocation({
        pathname: window.location.pathname,
      });
    };

    updateLocation();

    window.addEventListener(LUMI_SURVEY_NAVIGATION_EVENT, updateLocation);
    window.addEventListener("popstate", updateLocation);
    window.addEventListener("hashchange", updateLocation);
    return () => {
      window.removeEventListener(LUMI_SURVEY_NAVIGATION_EVENT, updateLocation);
      window.removeEventListener("popstate", updateLocation);
      window.removeEventListener("hashchange", updateLocation);
    };
  }, [isBrowser, shouldCollectLocation]);

  useEffect(() => {
    if (!surveyWindow || hasSimulatedViewport) return;
    const updateViewport = () => {
      const { innerWidth: width, innerHeight: height } = surveyWindow;
      setMeasuredViewport((current) =>
        current.width === width && current.height === height
          ? current
          : { width, height },
      );
    };

    surveyWindow.addEventListener("resize", updateViewport);
    updateViewport();
    return () => {
      surveyWindow.removeEventListener("resize", updateViewport);
    };
  }, [hasSimulatedViewport, surveyWindow]);

  const deviceType = simulatedViewport
    ? classifyDeviceTypeByViewport(simulatedViewport.width)
    : detectDeviceType(viewport.width, surveyWindow?.navigator);

  return useMemo((): LumiSurveyContext => {
    return {
      // System-collected
      viewport,
      deviceType,
      userAgent: surveyWindow?.navigator.userAgent,
      screenResolution: surveyWindow
        ? {
            width: surveyWindow.screen.width,
            height: surveyWindow.screen.height,
          }
        : undefined,
      // User-provided
      // NOTE: url/pathname are opt-in. If you enable auto-collection, make sure
      // your routes do not include identifiers. Prefer passing a sanitized
      // route key/template explicitly.
      url: userContext?.url,
      pathname:
        userContext?.pathname ??
        (shouldCollectLocation ? location.pathname : undefined),
      tags: userContext?.tags,
      debug: userContext?.debug,
    };
  }, [
    location.pathname,
    surveyWindow,
    shouldCollectLocation,
    userContext?.pathname,
    userContext?.url,
    userContext?.debug,
    userContext?.tags,
    viewport,
    deviceType,
  ]);
}
