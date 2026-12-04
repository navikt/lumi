import { useEffect, useMemo, useState } from "react";
import type { ScreenResolutionBucket } from "../../../contracts/lumiApi.js";
import type { LumiSurveyContext } from "../../../core/types.js";
import { getVisibilityMetadata } from "../../../core/visibilityMetadata.js";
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

/** The same longest-edge ranges as the dashboard's screen resolution chart. */
function screenBucket(screen?: Screen): ScreenResolutionBucket | undefined {
  if (!screen || screen.width <= 0 || screen.height <= 0) return undefined;
  const longest = Math.max(screen.width, screen.height);
  if (longest < 1280) return "under-1280";
  if (longest < 1920) return "1280-1919";
  if (longest < 2560) return "1920-2559";
  return "2560-plus";
}

/**
 * Prepares the submission context and the metadata used locally by conditions.
 * Note: This hook is client-only - the widget is never server-rendered.
 *
 * @param userContext - Optional user-provided context (app, tags, debug)
 */
export function useEnrichedContext(
  userContext?: LumiSurveyContext,
  options?: EnrichedContextOptions,
) {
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

  return useMemo(() => {
    const screen = surveyWindow?.screen;
    const context: LumiSurveyContext = {
      deviceType,
      screenResolutionBucket: screenBucket(screen),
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
    const metadata = getVisibilityMetadata({
      ...context,
      viewport,
      screenResolution: screen && {
        width: screen.width,
        height: screen.height,
      },
      userAgent: surveyWindow?.navigator.userAgent,
    });
    return { context, metadata };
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
