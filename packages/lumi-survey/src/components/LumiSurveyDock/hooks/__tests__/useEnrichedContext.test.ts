import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useEnrichedContext } from "../useEnrichedContext.js";

describe("useEnrichedContext", () => {
  const originalUserAgent = Object.getOwnPropertyDescriptor(
    Navigator.prototype,
    "userAgent",
  );
  const originalUserAgentData = Object.getOwnPropertyDescriptor(
    Navigator.prototype,
    "userAgentData",
  );

  afterEach(() => {
    if (originalUserAgent === undefined) {
      Reflect.deleteProperty(Navigator.prototype, "userAgent");
    } else {
      Object.defineProperty(
        Navigator.prototype,
        "userAgent",
        originalUserAgent,
      );
    }

    if (originalUserAgentData === undefined) {
      Reflect.deleteProperty(Navigator.prototype, "userAgentData");
    } else {
      Object.defineProperty(
        Navigator.prototype,
        "userAgentData",
        originalUserAgentData,
      );
    }
  });

  it("does not auto-collect url/pathname (privacy)", async () => {
    window.history.replaceState({}, "", "/");

    const { result } = renderHook(() => useEnrichedContext());

    await waitFor(() => {
      expect(result.current.context.pathname).toBeUndefined();
      expect(result.current.context.url).toBeUndefined();
    });
  });

  it("auto-collects pathname when opted in", async () => {
    window.history.replaceState({}, "", "/some-route");

    const { result } = renderHook(() =>
      useEnrichedContext(undefined, { collectLocation: true }),
    );

    await waitFor(() => {
      expect(result.current.context.pathname).toBe("/some-route");
    });
  });

  it("passes through user-provided url/pathname", async () => {
    const { result } = renderHook(() =>
      useEnrichedContext(
        {
          pathname: "/oppfolgingsplan/:uuid",
          url: "https://example.test/oppfolgingsplan/:uuid",
          tags: { rolle: "test" },
        },
        { collectLocation: true },
      ),
    );

    await waitFor(() => {
      expect(result.current.context.pathname).toBe("/oppfolgingsplan/:uuid");
      expect(result.current.context.url).toBe(
        "https://example.test/oppfolgingsplan/:uuid",
      );
      expect(result.current.context.tags).toEqual({ rolle: "test" });
    });
  });

  it.each([
    [390, 844, "under-1280"],
    [1280, 800, "1280-1919"],
    [1080, 1920, "1920-2559"],
    [2560, 1440, "2560-plus"],
    [0, 800, undefined],
  ] as const)("groups a %i × %i screen", (width, height, bucket) => {
    const screenWidth = vi.spyOn(screen, "width", "get").mockReturnValue(width);
    const screenHeight = vi
      .spyOn(screen, "height", "get")
      .mockReturnValue(height);
    try {
      const { result } = renderHook(() => useEnrichedContext());
      expect(result.current.context.screenResolutionBucket).toBe(bucket);
    } finally {
      screenWidth.mockRestore();
      screenHeight.mockRestore();
    }
  });

  it("updates viewport and deviceType on resize", async () => {
    const originalWidth = window.innerWidth;
    const originalHeight = window.innerHeight;

    Object.defineProperty(Navigator.prototype, "userAgentData", {
      value: { mobile: true, platform: "iOS" },
      configurable: true,
    });
    Object.defineProperty(Navigator.prototype, "userAgent", {
      value:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
      configurable: true,
    });

    Object.defineProperty(window, "innerWidth", {
      value: 500,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(window, "innerHeight", {
      value: 900,
      configurable: true,
      writable: true,
    });

    const { result } = renderHook(() => useEnrichedContext());

    act(() => {
      window.dispatchEvent(new Event("resize"));
    });

    await waitFor(() => {
      expect(result.current.metadata?.viewport).toEqual({
        width: 500,
        height: 900,
      });
      expect(result.current.context.deviceType).toBe("mobile");
      expect(result.current.metadata?.screenResolution).toEqual({
        width: screen.width,
        height: screen.height,
      });
    });

    Object.defineProperty(window, "innerWidth", {
      value: originalWidth,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(window, "innerHeight", {
      value: originalHeight,
      configurable: true,
      writable: true,
    });
  });

  it("resumes measuring the survey window when the simulated viewport is removed", () => {
    const frame = document.createElement("iframe");
    document.body.append(frame);
    const surveyWindow = frame.contentWindow;
    if (!surveyWindow) throw new Error("Expected an iframe window");

    const { result, rerender, unmount } = renderHook(
      ({ simulatedViewport }) =>
        useEnrichedContext(undefined, { surveyWindow, simulatedViewport }),
      {
        initialProps: {
          simulatedViewport: { width: 300, height: 600 } as
            | { width: number; height: number }
            | undefined,
        },
      },
    );
    try {
      expect(result.current.metadata?.viewport).toEqual({
        width: 300,
        height: 600,
      });
      expect(result.current.context.deviceType).toBe("mobile");

      Object.defineProperty(surveyWindow, "innerWidth", { value: 910 });
      Object.defineProperty(surveyWindow, "innerHeight", { value: 370 });
      rerender({ simulatedViewport: undefined });

      expect(result.current.metadata?.viewport).toEqual({
        width: 910,
        height: 370,
      });
    } finally {
      unmount();
      frame.remove();
    }
  });
});
