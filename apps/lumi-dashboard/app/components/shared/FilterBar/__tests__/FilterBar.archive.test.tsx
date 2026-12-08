import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardDataBoundary } from "~/components/shared/DashboardDataBoundary";
import { resolveDashboardPeriod } from "~/utils/dashboardPeriod";
import { FilterBar } from "../index";
import { SEARCH_QUERY_DEBOUNCE_MS } from "../useDebouncedSearchQuery";

const { mockParams, mockSetParams, mockResetParams, mockBootstrap, mockStats } =
  vi.hoisted(() => ({
    mockParams: {
      team: "team-test" as string | undefined,
      app: undefined as string | undefined,
      surveyId: "survey-archived" as string | undefined,
      task: undefined as string | undefined,
      showArchived: undefined as string | undefined,
      dateMode: "auto" as "auto" | "fixed" | "relative" | undefined,
      periodPreset: undefined as string | undefined,
      fromDate: "2026-07-23" as string | undefined,
      toDate: "2026-08-21" as string | undefined,
      query: undefined as string | undefined,
    },
    mockSetParams: vi.fn(),
    mockResetParams: vi.fn(),
    mockBootstrap: {
      data: undefined as unknown,
      isPending: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn().mockResolvedValue(undefined),
    },
    mockStats: {
      data: undefined as unknown,
      isPending: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn().mockResolvedValue(undefined),
    },
  }));

const { mockToday } = vi.hoisted(() => ({
  mockToday: { value: "2026-08-21" },
}));

vi.mock("~/hooks/useOsloToday", () => ({
  useOsloToday: () => mockToday.value,
}));

vi.mock("~/components/shared/Header", () => ({ Header: () => null }));

vi.mock("~/hooks/useSearchParams", () => ({
  useSearchParams: () => ({
    params: { ...mockParams },
    setParam: vi.fn(),
    setParams: (changes: unknown) => mockSetParams(changes),
    resetParams: mockResetParams,
  }),
}));

vi.mock("~/hooks/useFilterBootstrap", () => ({
  useFilterBootstrap: () => mockBootstrap,
  useCachedFilterBootstrap: () => mockBootstrap,
}));

function DashboardFilters() {
  return (
    <DashboardDataBoundary>
      <FilterBar />
    </DashboardDataBoundary>
  );
}

function loadedBootstrapData() {
  return {
    selectedTeam: "team-test",
    availableTeams: ["team-test"],
    apps: ["app-test", "app-archived"],
    surveysByApp: {
      "app-test": ["survey-active", "survey-archived"],
      "app-archived": ["survey-only-archived"],
    },
    tags: [],
    surveyMeta: {
      "survey-active": {
        archivedAt: null,
        firstSubmissionAt: "2024-01-01T12:00:00Z",
        lastSubmissionAt: "2024-02-18T12:00:00Z",
      },
      "survey-archived": { archivedAt: "2026-08-01T10:00:00Z" },
      "survey-only-archived": { archivedAt: "2026-08-02T10:00:00Z" },
    },
  };
}

function sharedSurveyBootstrapData() {
  return {
    ...loadedBootstrapData(),
    apps: ["app-a", "app-b"],
    surveysByApp: {
      "app-a": ["shared-survey"],
      "app-b": ["shared-survey"],
    },
    surveyMeta: {
      "shared-survey": {
        archivedAt: null,
        firstSubmissionAt: "2024-05-01T12:00:00Z",
        lastSubmissionAt: "2024-05-30T12:00:00Z",
      },
    },
    surveyMetaByApp: {
      "app-a": {
        "shared-survey": {
          archivedAt: null,
          firstSubmissionAt: "2024-01-01T12:00:00Z",
          lastSubmissionAt: "2024-02-18T12:00:00Z",
        },
      },
      "app-b": {
        "shared-survey": {
          archivedAt: null,
          firstSubmissionAt: "2024-05-01T12:00:00Z",
          lastSubmissionAt: "2024-05-30T12:00:00Z",
        },
      },
    },
  };
}

vi.mock("~/hooks/useStats", () => ({
  useStats: () => mockStats,
}));

vi.mock("~/hooks/useThemes", () => ({
  useThemes: () => ({ themes: [] }),
}));

/**
 * The argument of the call that took the survey out of the filter.
 * toHaveBeenCalledWith treats a missing key as undefined, so the tests check
 * the task key on it.
 */
function surveyClearingCall() {
  return mockSetParams.mock.calls
    .map(([next]) => next)
    .find((next) => "surveyId" in next && next.surveyId === undefined);
}

describe("FilterBar archive state", () => {
  beforeEach(() => {
    mockParams.app = undefined;
    mockParams.surveyId = "survey-archived";
    mockParams.task = undefined;
    mockParams.showArchived = undefined;
    mockParams.dateMode = "auto";
    mockParams.periodPreset = undefined;
    mockToday.value = "2026-08-21";
    mockParams.fromDate = "2026-07-23";
    mockParams.toDate = "2026-08-21";
    mockParams.query = undefined;
    mockBootstrap.data = loadedBootstrapData();
    mockBootstrap.isPending = false;
    mockBootstrap.isError = false;
    mockBootstrap.isFetching = false;
    mockStats.isError = false;
    mockStats.isFetching = false;
    mockSetParams.mockClear();
    mockResetParams.mockClear();
    mockBootstrap.refetch.mockClear();
    mockStats.refetch.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows an explicit error instead of empty filters and retries the failed query", () => {
    mockBootstrap.isError = true;
    mockBootstrap.refetch.mockImplementationOnce(
      () => new Promise<never>(() => undefined),
    );

    render(<FilterBar />);

    expect(screen.getByText("Kunne ikke hente filtre")).toBeInTheDocument();
    expect(
      screen.queryByRole("combobox", { name: "App" }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Prøv igjen" }));

    expect(mockBootstrap.refetch).toHaveBeenCalledOnce();
    expect(mockStats.refetch).not.toHaveBeenCalled();
    expect(mockSetParams).not.toHaveBeenCalled();
  });

  it("keeps recovery filters available when only dashboard stats fail", () => {
    mockStats.isError = true;

    render(<FilterBar />);

    expect(
      screen.getAllByRole("combobox", { name: "Survey" }).length,
    ).toBeGreaterThan(0);
    expect(
      screen.queryByText("Kunne ikke hente filtre"),
    ).not.toBeInTheDocument();
  });

  it("does not clear an app filter while bootstrap is still loading", () => {
    mockParams.app = "app-test";
    mockParams.surveyId = "survey-active";
    mockBootstrap.data = undefined;
    mockBootstrap.isPending = true;

    render(<DashboardFilters />);

    expect(mockSetParams).not.toHaveBeenCalled();
  });

  it("hides and clears a selected archived survey while the toggle is off", async () => {
    const automaticPeriod = resolveDashboardPeriod({ dateMode: "auto" });
    mockParams.task = "task-1";
    render(<DashboardFilters />);

    expect(
      screen.queryByRole("option", { name: "survey-archived" }),
    ).not.toBeInTheDocument();
    await waitFor(() =>
      expect(mockSetParams).toHaveBeenCalledWith({
        surveyId: undefined,
        task: undefined,
        choice: undefined,
        rating: undefined,
        phrase: undefined,
        dateMode: "auto",
        fromDate: automaticPeriod.fromDate,
        toDate: automaticPeriod.toDate,
        page: "1",
      }),
    );
    expect(surveyClearingCall()).toHaveProperty("task", undefined);
  });

  it("persists archive visibility in the URL and reveals archive-only apps", () => {
    mockParams.surveyId = undefined;
    mockParams.showArchived = "true";
    render(<FilterBar />);

    expect(
      screen.getAllByRole("option", { name: "app-archived" }),
    ).toHaveLength(2);
    expect(
      screen.getAllByRole("option", { name: "survey-only-archived" }),
    ).toHaveLength(2);
    const archiveSwitches = screen.getAllByRole("checkbox", {
      name: "Arkiverte (2)",
    });
    expect(archiveSwitches[0]).toBeChecked();

    fireEvent.click(archiveSwitches[0]);
    expect(mockSetParams).toHaveBeenCalledWith({ showArchived: undefined });
  });

  it("writes archive visibility to the URL when the switch is enabled", () => {
    mockParams.surveyId = undefined;
    render(<FilterBar />);

    const archiveSwitches = screen.getAllByRole("checkbox", {
      name: "Arkiverte (2)",
    });
    expect(archiveSwitches[0]).not.toBeChecked();

    fireEvent.click(archiveSwitches[0]);
    expect(mockSetParams).toHaveBeenCalledWith({ showArchived: "true" });
  });

  it("moves an automatic period to the selected survey's newest responses", () => {
    mockParams.surveyId = undefined;
    render(<FilterBar />);

    fireEvent.change(screen.getAllByRole("combobox", { name: "Survey" })[0], {
      target: { value: "survey-active" },
    });

    expect(mockSetParams).toHaveBeenCalledWith({
      surveyId: "survey-active",
      task: undefined,
      choice: undefined,
      rating: undefined,
      phrase: undefined,
      dateMode: "auto",
      fromDate: "2024-01-20",
      toDate: "2024-02-18",
      page: "1",
    });
  });

  it("preserves a fixed period when switching survey", () => {
    mockParams.surveyId = undefined;
    mockParams.dateMode = "fixed";
    render(<FilterBar />);

    fireEvent.change(screen.getAllByRole("combobox", { name: "Survey" })[0], {
      target: { value: "survey-active" },
    });

    expect(mockSetParams).toHaveBeenCalledWith({
      surveyId: "survey-active",
      task: undefined,
      choice: undefined,
      rating: undefined,
      phrase: undefined,
      page: "1",
    });
  });

  it("clears the task filter when the survey changes", () => {
    mockParams.surveyId = "survey-other";
    mockParams.task = "task-1";
    mockParams.dateMode = "fixed";
    mockBootstrap.data = {
      ...loadedBootstrapData(),
      surveysByApp: {
        ...loadedBootstrapData().surveysByApp,
        "app-test": ["survey-active", "survey-other"],
      },
      surveyMeta: {
        ...loadedBootstrapData().surveyMeta,
        "survey-other": { archivedAt: null },
      },
    };
    render(<FilterBar />);
    mockSetParams.mockClear();

    fireEvent.change(screen.getAllByRole("combobox", { name: "Survey" })[0], {
      target: { value: "survey-active" },
    });

    expect(mockSetParams.mock.lastCall?.[0]).toHaveProperty("task", undefined);
  });

  it("offers the survey response period when a fixed period does not overlap", async () => {
    mockParams.surveyId = "survey-active";
    mockParams.dateMode = "fixed";
    mockParams.fromDate = "2026-08-01";
    mockParams.toDate = "2026-08-21";
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callback(0);
      return 0;
    });

    render(<FilterBar />);

    expect(
      screen.getByText(
        "Surveyen har registrerte svar fra 01.01.2024 til 18.02.2024.",
      ),
    ).toBeInTheDocument();
    // CSS hides one of the two period buttons. Here the first one shows.
    const [periodButton] = screen.getAllByRole("button", { name: /^Periode:/ });
    vi.spyOn(periodButton, "getClientRects").mockReturnValue([
      new DOMRect(0, 0, 100, 32),
    ] as unknown as DOMRectList);

    fireEvent.click(
      screen.getByRole("button", { name: "Vis hele svarperioden" }),
    );

    expect(mockSetParams).toHaveBeenCalledWith({
      dateMode: "fixed",
      fromDate: "2024-01-01",
      toDate: "2024-02-18",
      page: "1",
    });
    expect(mockSetParams.mock.lastCall?.[0]).toHaveProperty(
      "periodPreset",
      undefined,
    );
    await waitFor(() => expect(periodButton).toHaveFocus());
  });

  it("resolves an automatic period for a survey opened from a direct URL", async () => {
    mockParams.surveyId = "survey-active";
    render(<DashboardFilters />);

    await waitFor(() =>
      expect(mockSetParams).toHaveBeenCalledWith({
        dateMode: "auto",
        fromDate: "2024-01-20",
        toDate: "2024-02-18",
        page: "1",
      }),
    );
  });

  it("clears the app when its final visible survey is archived", async () => {
    const automaticPeriod = resolveDashboardPeriod({ dateMode: "auto" });
    mockParams.app = "app-archived";
    mockParams.surveyId = "survey-only-archived";
    mockParams.task = "task-1";
    render(<DashboardFilters />);

    await waitFor(() =>
      expect(mockSetParams).toHaveBeenCalledWith({
        app: undefined,
        surveyId: undefined,
        task: undefined,
        choice: undefined,
        rating: undefined,
        phrase: undefined,
        dateMode: "auto",
        fromDate: automaticPeriod.fromDate,
        toDate: automaticPeriod.toDate,
        page: "1",
      }),
    );
    expect(surveyClearingCall()).toHaveProperty("task", undefined);
  });

  it("returns to a rolling automatic period when an app change clears the survey", () => {
    const automaticPeriod = resolveDashboardPeriod({ dateMode: "auto" });
    mockParams.app = "app-test";
    mockParams.surveyId = "survey-active";
    mockParams.task = "task-1";
    mockBootstrap.data = {
      ...loadedBootstrapData(),
      apps: ["app-test", "app-other"],
      surveysByApp: {
        ...loadedBootstrapData().surveysByApp,
        "app-other": ["survey-other"],
      },
      surveyMeta: {
        ...loadedBootstrapData().surveyMeta,
        "survey-other": { archivedAt: null },
      },
    };

    render(<FilterBar />);
    mockSetParams.mockClear();

    fireEvent.change(screen.getAllByRole("combobox", { name: "App" })[0], {
      target: { value: "app-other" },
    });

    expect(mockSetParams).toHaveBeenCalledWith(
      expect.objectContaining({
        app: "app-other",
        surveyId: undefined,
        dateMode: "auto",
        fromDate: automaticPeriod.fromDate,
        toDate: automaticPeriod.toDate,
      }),
    );
    expect(surveyClearingCall()).toHaveProperty("task", undefined);
  });

  it("returns to a rolling automatic period when a team change clears the survey", () => {
    const automaticPeriod = resolveDashboardPeriod({ dateMode: "auto" });
    mockParams.surveyId = "survey-active";
    mockBootstrap.data = {
      ...loadedBootstrapData(),
      availableTeams: ["team-test", "team-other"],
    };

    render(<FilterBar />);
    mockSetParams.mockClear();

    fireEvent.change(screen.getAllByRole("combobox", { name: "Team" })[0], {
      target: { value: "team-other" },
    });

    expect(mockSetParams).toHaveBeenCalledWith(
      expect.objectContaining({
        team: "team-other",
        surveyId: undefined,
        dateMode: "auto",
        fromDate: automaticPeriod.fromDate,
        toDate: automaticPeriod.toDate,
      }),
    );
  });

  it("resets all filters in one navigation to a bounded automatic period", () => {
    const automaticPeriod = resolveDashboardPeriod({ dateMode: "auto" });
    mockParams.surveyId = undefined;
    mockParams.query = "søketekst";

    render(<FilterBar />);

    fireEvent.click(
      screen.getAllByRole("button", {
        name: "Nullstill alle filtre til standard (siste 30 dager)",
      })[0],
    );

    expect(mockResetParams).toHaveBeenCalledWith({
      team: "team-test",
      dateMode: "auto",
      fromDate: automaticPeriod.fromDate,
      toDate: automaticPeriod.toDate,
      page: "1",
    });
    expect(mockSetParams).not.toHaveBeenCalled();
  });

  it("offers reset when the only active filter is a fixed period", () => {
    mockParams.surveyId = undefined;
    mockParams.dateMode = "fixed";
    mockParams.fromDate = "2024-02-01";
    mockParams.toDate = "2024-02-18";

    render(<FilterBar />);

    // The icon-only button on small screens is named by its label, and the
    // text button is named "Nullstill" and described by its tooltip.
    expect(
      screen.getByRole("button", {
        name: "Nullstill alle filtre til standard (siste 30 dager)",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Nullstill" }),
    ).toHaveAccessibleDescription(
      "Nullstill alle filtre til standard (siste 30 dager)",
    );
  });

  it("anchors a shared survey to the selected app's response period", async () => {
    mockParams.app = "app-a";
    mockParams.surveyId = "shared-survey";
    mockBootstrap.data = sharedSurveyBootstrapData();

    render(<DashboardFilters />);

    await waitFor(() =>
      expect(mockSetParams).toHaveBeenCalledWith({
        dateMode: "auto",
        fromDate: "2024-01-20",
        toDate: "2024-02-18",
        page: "1",
      }),
    );
  });

  it("shows the selected app's response period for a fixed shared survey", () => {
    mockParams.app = "app-a";
    mockParams.surveyId = "shared-survey";
    mockParams.dateMode = "fixed";
    mockParams.fromDate = "2026-08-01";
    mockParams.toDate = "2026-08-21";
    mockBootstrap.data = sharedSurveyBootstrapData();

    render(<FilterBar />);

    expect(
      screen.getByText(
        "Surveyen har registrerte svar fra 01.01.2024 til 18.02.2024.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(
        "Surveyen har registrerte svar fra 01.05.2024 til 30.05.2024.",
      ),
    ).not.toBeInTheDocument();
  });

  it("falls back to global survey metadata for an older bootstrap response", async () => {
    mockParams.app = "app-test";
    mockParams.surveyId = "survey-active";
    mockBootstrap.data = loadedBootstrapData();

    render(<DashboardFilters />);

    await waitFor(() =>
      expect(mockSetParams).toHaveBeenCalledWith({
        dateMode: "auto",
        fromDate: "2024-01-20",
        toDate: "2024-02-18",
        page: "1",
      }),
    );
  });

  it("falls back to global metadata when the selected app has no survey entry", async () => {
    const bootstrap = sharedSurveyBootstrapData();
    mockParams.app = "app-a";
    mockParams.surveyId = "shared-survey";
    mockBootstrap.data = {
      ...bootstrap,
      surveyMetaByApp: {
        ...bootstrap.surveyMetaByApp,
        "app-a": {},
      },
    };

    render(<DashboardFilters />);

    await waitFor(() =>
      expect(mockSetParams).toHaveBeenCalledWith({
        dateMode: "auto",
        fromDate: "2024-05-01",
        toDate: "2024-05-30",
        page: "1",
      }),
    );
  });

  it("reanchors a shared survey when switching to another app", () => {
    mockParams.app = "app-a";
    mockParams.surveyId = "shared-survey";
    mockParams.fromDate = "2024-01-20";
    mockParams.toDate = "2024-02-18";
    mockBootstrap.data = sharedSurveyBootstrapData();

    render(<DashboardFilters />);
    expect(mockSetParams).not.toHaveBeenCalled();

    fireEvent.change(screen.getAllByRole("combobox", { name: "App" })[0], {
      target: { value: "app-b" },
    });
    expect(mockSetParams).toHaveBeenCalledWith({
      app: "app-b",
      page: "1",
      phrase: undefined,
      choice: undefined,
      rating: undefined,
      dateMode: "auto",
      fromDate: "2024-05-01",
      toDate: "2024-05-30",
    });
    expect(mockSetParams).toHaveBeenCalledOnce();
  });

  describe("with «Fra første svar»", () => {
    beforeEach(() => {
      mockParams.surveyId = "survey-active";
      mockParams.dateMode = "relative";
      mockParams.periodPreset = "sinceFirst";
      mockParams.fromDate = undefined;
      mockParams.toDate = "2026-08-21";
    });

    /** The calls that wrote a period. */
    function periodWrites() {
      return mockSetParams.mock.calls
        .map(([next]) => next)
        .filter(
          (next) =>
            "dateMode" in next || "fromDate" in next || "toDate" in next,
        );
    }

    it("names the period with the first answer and leaves it in the address", () => {
      render(<DashboardFilters />);

      expect(
        screen.getAllByRole("button", {
          name: "Periode: Fra første svar (01.01.2024)",
        })[0],
      ).toBeInTheDocument();
      expect(periodWrites()).toEqual([]);
    });

    it("keeps the period when the survey or the app changes", () => {
      mockParams.app = "app-test";
      mockBootstrap.data = {
        ...loadedBootstrapData(),
        apps: ["app-test", "app-other"],
        surveysByApp: {
          ...loadedBootstrapData().surveysByApp,
          "app-test": ["survey-active", "survey-other"],
          "app-other": ["survey-third"],
        },
        surveyMeta: {
          ...loadedBootstrapData().surveyMeta,
          "survey-other": { archivedAt: null },
          "survey-third": { archivedAt: null },
        },
      };
      render(<DashboardFilters />);
      mockSetParams.mockClear();

      fireEvent.change(screen.getAllByRole("combobox", { name: "Survey" })[0], {
        target: { value: "survey-other" },
      });
      fireEvent.change(screen.getAllByRole("combobox", { name: "App" })[0], {
        target: { value: "app-other" },
      });

      expect(mockSetParams).toHaveBeenCalledTimes(2);
      expect(periodWrites()).toEqual([]);
    });

    it("keeps the period when the team changes", () => {
      mockBootstrap.data = {
        ...loadedBootstrapData(),
        availableTeams: ["team-test", "team-other"],
      };
      render(<DashboardFilters />);
      mockSetParams.mockClear();

      fireEvent.change(screen.getAllByRole("combobox", { name: "Team" })[0], {
        target: { value: "team-other" },
      });

      const [next] = mockSetParams.mock.lastCall ?? [];
      expect(next).toMatchObject({ team: "team-other", toDate: "2026-08-21" });
      expect(next).not.toHaveProperty("dateMode");
    });

    it("moves the end to today after midnight and keeps the page", () => {
      mockParams.toDate = "2026-08-20";

      render(<DashboardFilters />);

      expect(mockSetParams).toHaveBeenCalledWith({ toDate: "2026-08-21" });
    });

    it("does not move the end back to an earlier day", () => {
      // The address got tomorrow from a clock that is ahead of this one.
      mockParams.toDate = "2026-08-22";

      render(<DashboardFilters />);

      expect(mockSetParams).not.toHaveBeenCalledWith({ toDate: "2026-08-21" });
    });

    it("leaves the end of a fixed period alone after midnight", () => {
      mockParams.dateMode = "fixed";
      mockParams.periodPreset = undefined;
      mockParams.fromDate = "2026-08-01";
      mockParams.toDate = "2026-08-20";

      render(<DashboardFilters />);

      expect(mockSetParams).not.toHaveBeenCalledWith({ toDate: "2026-08-21" });
    });
  });
});

describe("FilterBar team in the URL", () => {
  beforeEach(() => {
    mockParams.team = undefined;
    mockParams.app = undefined;
    mockParams.surveyId = undefined;
    mockParams.showArchived = undefined;
    mockParams.dateMode = "auto";
    mockParams.fromDate = "2026-07-23";
    mockParams.toDate = "2026-08-21";
    mockParams.query = undefined;
    mockBootstrap.data = {
      ...loadedBootstrapData(),
      availableTeams: ["team-other", "team-test"],
    };
    mockBootstrap.isPending = false;
    mockBootstrap.isError = false;
    mockStats.isError = false;
    mockSetParams.mockClear();
  });

  afterEach(() => {
    mockParams.team = "team-test";
  });

  it("writes the default team into the URL for users in several teams", async () => {
    render(<DashboardFilters />);

    await waitFor(() =>
      expect(mockSetParams).toHaveBeenCalledWith({ team: "team-test" }),
    );
    expect(mockSetParams).toHaveBeenCalledOnce();
  });

  it("writes the team for users in one team as well", async () => {
    mockBootstrap.data = loadedBootstrapData();

    render(<DashboardFilters />);

    // A recipient in several teams would otherwise open their own default team.
    await waitFor(() =>
      expect(mockSetParams).toHaveBeenCalledWith({ team: "team-test" }),
    );
  });

  it("keeps a team that is already in the URL", () => {
    mockParams.team = "team-other";

    render(<DashboardFilters />);

    expect(mockSetParams).not.toHaveBeenCalled();
  });

  it("waits for bootstrap before choosing a team", () => {
    mockBootstrap.data = undefined;
    mockBootstrap.isPending = true;

    render(<DashboardFilters />);

    expect(mockSetParams).not.toHaveBeenCalled();
  });
});

describe("FilterBar search", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockParams.app = undefined;
    mockParams.surveyId = undefined;
    mockParams.showArchived = undefined;
    mockParams.dateMode = "auto";
    mockParams.fromDate = "2026-07-23";
    mockParams.toDate = "2026-08-21";
    mockParams.query = undefined;
    mockBootstrap.data = loadedBootstrapData();
    mockBootstrap.isPending = false;
    mockBootstrap.isError = false;
    mockBootstrap.isFetching = false;
    mockStats.data = undefined;
    mockStats.isPending = false;
    mockStats.isError = false;
    mockStats.isFetching = false;
    mockSetParams.mockClear();
    mockResetParams.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("updates the field immediately and commits only the final query", () => {
    render(<FilterBar showDetails />);
    const searchFields = screen.getAllByRole("textbox", { name: "Søk" });

    fireEvent.change(searchFields[0], { target: { value: "s" } });
    fireEvent.change(searchFields[0], { target: { value: "sø" } });
    fireEvent.change(searchFields[0], { target: { value: "søk" } });

    expect(searchFields[0]).toHaveValue("søk");
    expect(searchFields[1]).toHaveValue("søk");
    expect(mockSetParams).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(SEARCH_QUERY_DEBOUNCE_MS - 1);
    });
    expect(mockSetParams).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(mockSetParams).toHaveBeenCalledOnce();
    expect(mockSetParams).toHaveBeenCalledWith({
      query: "søk",
      phrase: undefined,
      page: "1",
    });
  });

  it("removes an empty query after the debounce period", () => {
    mockParams.query = "gammelt søk";
    render(<FilterBar showDetails />);

    fireEvent.change(screen.getAllByRole("textbox", { name: "Søk" })[0], {
      target: { value: "" },
    });

    act(() => {
      vi.advanceTimersByTime(SEARCH_QUERY_DEBOUNCE_MS);
    });
    expect(mockSetParams).toHaveBeenCalledWith({
      query: undefined,
      phrase: undefined,
      page: "1",
    });
  });

  it("uses a newer URL query and cancels the pending draft", () => {
    mockParams.query = "første";
    const { rerender } = render(<FilterBar showDetails />);

    fireEvent.change(screen.getAllByRole("textbox", { name: "Søk" })[0], {
      target: { value: "ventende" },
    });
    mockParams.query = "fra-url";
    rerender(<FilterBar showDetails />);

    for (const field of screen.getAllByRole("textbox", { name: "Søk" })) {
      expect(field).toHaveValue("fra-url");
    }

    act(() => {
      vi.advanceTimersByTime(SEARCH_QUERY_DEBOUNCE_MS);
    });
    expect(mockSetParams).not.toHaveBeenCalled();
  });

  it("keeps newer typing when the router acknowledges an earlier query", () => {
    const { rerender } = render(<FilterBar showDetails />);
    const searchField = screen.getAllByRole("textbox", { name: "Søk" })[0];

    fireEvent.change(searchField, { target: { value: "første" } });
    act(() => {
      vi.advanceTimersByTime(SEARCH_QUERY_DEBOUNCE_MS);
    });
    expect(mockSetParams).toHaveBeenCalledTimes(1);

    fireEvent.change(searchField, { target: { value: "nyere" } });
    mockParams.query = "første";
    rerender(<FilterBar showDetails />);

    for (const field of screen.getAllByRole("textbox", { name: "Søk" })) {
      expect(field).toHaveValue("nyere");
    }

    act(() => {
      vi.advanceTimersByTime(SEARCH_QUERY_DEBOUNCE_MS);
    });
    expect(mockSetParams).toHaveBeenLastCalledWith({
      query: "nyere",
      phrase: undefined,
      page: "1",
    });
    expect(mockSetParams).toHaveBeenCalledTimes(2);
  });

  it("commits a revert after an earlier query is acknowledged", () => {
    const { rerender } = render(<FilterBar showDetails />);
    const searchField = screen.getAllByRole("textbox", { name: "Søk" })[0];

    fireEvent.change(searchField, { target: { value: "første" } });
    act(() => {
      vi.advanceTimersByTime(SEARCH_QUERY_DEBOUNCE_MS);
    });
    expect(mockSetParams).toHaveBeenCalledTimes(1);

    fireEvent.change(searchField, { target: { value: "" } });
    act(() => {
      vi.advanceTimersByTime(SEARCH_QUERY_DEBOUNCE_MS);
    });
    expect(mockSetParams).toHaveBeenCalledTimes(1);

    mockParams.query = "første";
    rerender(<FilterBar showDetails />);

    expect(mockSetParams).toHaveBeenLastCalledWith({
      query: undefined,
      phrase: undefined,
      page: "1",
    });
    expect(mockSetParams).toHaveBeenCalledTimes(2);
  });

  it("keeps a pending query across an ordinary URL filter change", () => {
    const { rerender } = render(<FilterBar showDetails />);

    fireEvent.change(screen.getAllByRole("textbox", { name: "Søk" })[0], {
      target: { value: "ventende" },
    });
    mockParams.app = "app-test";
    rerender(<FilterBar showDetails />);

    for (const field of screen.getAllByRole("textbox", { name: "Søk" })) {
      expect(field).toHaveValue("ventende");
    }

    act(() => {
      vi.advanceTimersByTime(SEARCH_QUERY_DEBOUNCE_MS);
    });
    expect(mockSetParams).toHaveBeenCalledWith({
      query: "ventende",
      phrase: undefined,
      page: "1",
    });
  });

  it("cancels a pending query when filters are reset outside FilterBar", () => {
    mockParams.app = "app-test";
    const { rerender } = render(
      <FilterBar showDetails filterResetVersion={0} />,
    );

    fireEvent.change(screen.getAllByRole("textbox", { name: "Søk" })[0], {
      target: { value: "ventende" },
    });

    // The feedback empty state owns a separate reset action. Model its URL
    // update without calling FilterBar's local reset handler.
    mockParams.app = undefined;
    rerender(<FilterBar showDetails filterResetVersion={1} />);

    for (const field of screen.getAllByRole("textbox", { name: "Søk" })) {
      expect(field).toHaveValue("");
    }

    act(() => {
      vi.advanceTimersByTime(SEARCH_QUERY_DEBOUNCE_MS);
    });
    expect(mockSetParams).not.toHaveBeenCalled();
  });

  it("reasserts an external reset after an in-flight query is acknowledged", () => {
    const { rerender } = render(
      <FilterBar showDetails filterResetVersion={0} />,
    );

    fireEvent.change(screen.getAllByRole("textbox", { name: "Søk" })[0], {
      target: { value: "på vei" },
    });
    act(() => {
      vi.advanceTimersByTime(SEARCH_QUERY_DEBOUNCE_MS);
    });
    expect(mockSetParams).toHaveBeenCalledTimes(1);

    rerender(<FilterBar showDetails filterResetVersion={1} />);
    mockParams.query = "på vei";
    rerender(<FilterBar showDetails filterResetVersion={1} />);

    expect(mockSetParams).toHaveBeenLastCalledWith({
      query: undefined,
      phrase: undefined,
      page: "1",
    });
    expect(mockSetParams).toHaveBeenCalledTimes(2);
  });

  it("allows a new query when reset cancels an in-flight navigation", () => {
    const { rerender } = render(
      <FilterBar showDetails filterResetVersion={0} />,
    );

    fireEvent.change(screen.getAllByRole("textbox", { name: "Søk" })[0], {
      target: { value: "kansellert" },
    });
    act(() => {
      vi.advanceTimersByTime(SEARCH_QUERY_DEBOUNCE_MS);
    });
    expect(mockSetParams).toHaveBeenCalledTimes(1);

    rerender(<FilterBar showDetails filterResetVersion={1} />);
    fireEvent.change(screen.getAllByRole("textbox", { name: "Søk" })[0], {
      target: { value: "nytt søk" },
    });
    act(() => {
      vi.advanceTimersByTime(SEARCH_QUERY_DEBOUNCE_MS);
    });

    expect(mockSetParams).toHaveBeenLastCalledWith({
      query: "nytt søk",
      phrase: undefined,
      page: "1",
    });
    expect(mockSetParams).toHaveBeenCalledTimes(2);
  });

  it("ignores a discarded acknowledgement while a newer query is in flight", () => {
    const { rerender } = render(
      <FilterBar showDetails filterResetVersion={0} />,
    );
    const searchField = screen.getAllByRole("textbox", { name: "Søk" })[0];

    fireEvent.change(searchField, { target: { value: "kansellert" } });
    act(() => {
      vi.advanceTimersByTime(SEARCH_QUERY_DEBOUNCE_MS);
    });
    rerender(<FilterBar showDetails filterResetVersion={1} />);

    fireEvent.change(searchField, { target: { value: "nyeste" } });
    act(() => {
      vi.advanceTimersByTime(SEARCH_QUERY_DEBOUNCE_MS);
    });
    expect(mockSetParams).toHaveBeenCalledTimes(2);

    mockParams.query = "kansellert";
    rerender(<FilterBar showDetails filterResetVersion={1} />);
    for (const field of screen.getAllByRole("textbox", { name: "Søk" })) {
      expect(field).toHaveValue("nyeste");
    }

    mockParams.query = "nyeste";
    rerender(<FilterBar showDetails filterResetVersion={1} />);
    expect(mockSetParams).toHaveBeenCalledTimes(2);
  });

  it("treats the same query as external after a canceled navigation settles", async () => {
    let settleNavigation: (() => void) | undefined;
    mockSetParams.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        settleNavigation = resolve;
      }),
    );
    const { rerender } = render(
      <FilterBar showDetails filterResetVersion={0} />,
    );

    fireEvent.change(screen.getAllByRole("textbox", { name: "Søk" })[0], {
      target: { value: "kansellert" },
    });
    act(() => {
      vi.advanceTimersByTime(SEARCH_QUERY_DEBOUNCE_MS);
    });
    rerender(<FilterBar showDetails filterResetVersion={1} />);

    await act(async () => {
      settleNavigation?.();
    });
    mockParams.query = "kansellert";
    rerender(<FilterBar showDetails filterResetVersion={1} />);

    for (const field of screen.getAllByRole("textbox", { name: "Søk" })) {
      expect(field).toHaveValue("kansellert");
    }
    expect(mockSetParams).toHaveBeenCalledOnce();
  });

  it("cancels a pending query when all filters are reset", () => {
    mockParams.app = "app-test";
    render(<FilterBar showDetails />);

    fireEvent.change(screen.getAllByRole("textbox", { name: "Søk" })[0], {
      target: { value: "ventende" },
    });
    fireEvent.click(
      screen.getAllByRole("button", {
        name: "Nullstill alle filtre til standard (siste 30 dager)",
      })[0],
    );

    for (const field of screen.getAllByRole("textbox", { name: "Søk" })) {
      expect(field).toHaveValue("");
    }
    expect(mockResetParams).toHaveBeenCalledOnce();

    act(() => {
      vi.advanceTimersByTime(SEARCH_QUERY_DEBOUNCE_MS);
    });
    expect(mockSetParams).not.toHaveBeenCalled();
  });
});
