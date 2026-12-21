import { SPECIALIZED_SURVEY_FIELD_IDS } from "@navikt/lumi-survey";
import { serverEnv } from "~/serverEnv";
import type {
  BlockerResponse,
  DiscoveryResponse,
  FeedbackDto,
  FeedbackPage,
  FeedbackStats,
  TaskPriorityResponse,
  TeamsAndApps,
  TopTasksResponse,
} from "~/types/api";
import { parseChoiceParam } from "~/utils/choiceFilterUtils";
import { parseRatingParam } from "~/utils/ratingFilterUtils";
import { MOCK_ANALYSIS_BUDGET_SURVEY_ID } from "./analysisBudget";

import {
  generateComplexSurveyData,
  generateDiscoveryMockData,
  generateNpsSurveyData,
  generateStarsRatingSurveyData,
  generateSurveyData,
  generateTaskPriorityMockData,
  generateThumbsSurveyData,
  generateTopTasksMockData,
} from "./generators";

import {
  createContext,
  createMultiChoiceAnswer,
  createRatingAnswer,
  createSingleChoiceAnswer,
  createTextAnswer,
} from "./helpers";

export {
  generateComplexSurveyData,
  generateDiscoveryMockData,
  generateSurveyData,
  generateTaskPriorityMockData,
  generateTopTasksMockData,
};

import { ApiErrorException, ErrorType } from "~/types/errors";
import {
  type RedactFeedbackInput,
  redactTextPreview,
  textRedactionHash,
} from "~/utils/textRedaction";
import { calculateQuestionTrend } from "./questionTrend";
import { REDACTION_FIXTURE_NAMES } from "./redactionFixtures";
import { calculateStats } from "./stats";
import {
  getMockBlockerStats as calculateBlockerStats,
  getMockDiscoveryStats as calculateDiscoveryStats,
  getMockTopTasksStats as calculateTopTasksStats,
} from "./stats/index";
import { getMockTaskPriorityStats as calculateTaskPriorityStats } from "./stats/taskPriority";
import { sykmeldtTopics } from "./topics";
import { applyFeedbackFilters } from "./utils/filters";

export {
  DISCOVERY_RESPONSES,
  PRIORITY_TASKS,
  sykmeldtTopics,
} from "./topics";

// ============================================
// Mock feedback data - One survey per type for showcase
// ============================================

function generateFieldStatsOrderingSurveyData(count: number): FeedbackDto[] {
  const items: FeedbackDto[] = [];
  const osloDateParts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Oslo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .formatToParts(new Date())
    .reduce<Record<string, string>>((parts, part) => {
      if (part.type !== "literal") parts[part.type] = part.value;
      return parts;
    }, {});
  // Mock date filters compare ISO strings to calendar-date query params. Keep
  // this E2E-only survey safely inside today's Oslo date, including the hours
  // after Oslo midnight but before UTC midnight.
  const now = new Date(
    `${osloDateParts.year}-${osloDateParts.month}-${osloDateParts.day}T12:00:00Z`,
  );

  for (let i = 0; i < count; i++) {
    const minutesAgo = i * 7;
    const timestamp = new Date(
      now.getTime() - minutesAgo * 60_000,
    ).toISOString();

    items.push({
      id: `ordering-${i}`,
      submittedAt: timestamp,
      app: "syfo-oppfolgingsplan-frontend",
      surveyId: "survey-ordering",
      surveyType: "custom",
      context: createContext("/ordering", "desktop"),
      metadata: { sampleGroup: i < 3 ? "small" : "other" },
      answers: [
        createRatingAnswer("svar", "Ordering Q1", 5),
        createSingleChoiceAnswer(
          "single-choice",
          "Ordering Q2",
          "often",
          undefined,
          [
            { id: "often", label: "Ofte" },
            { id: "rarely", label: "Sjelden" },
          ],
        ),
        createTextAnswer("text-comment", "Ordering Q3", `third-${i}`),
        createMultiChoiceAnswer(
          "multi-choice",
          "Ordering Q4",
          ["time", "rules"],
          undefined,
          [
            { id: "time", label: "Tid" },
            { id: "rules", label: "Regelverk" },
          ],
        ),
      ],
      sensitiveDataRedacted: false,
    });
  }

  return items;
}

/**
 * A deterministic survey whose complete response period is well outside the
 * dashboard's rolling 30-day default. This keeps the historical-period E2E
 * coverage stable regardless of when the test suite runs.
 */
function generateHistoricalSurveyData(): FeedbackDto[] {
  const submissions = [
    ["2024-02-10T09:00:00.000Z", 2],
    ["2024-02-11T09:00:00.000Z", 3],
    ["2024-02-13T09:00:00.000Z", 4],
    ["2024-02-15T09:00:00.000Z", 5],
    ["2024-02-17T09:00:00.000Z", 4],
    ["2024-02-18T09:00:00.000Z", 5],
  ] as const;

  return submissions.map(([submittedAt, rating], index) => ({
    id: `historical-${index + 1}`,
    submittedAt,
    app: "syfo-oppfolgingsplan-frontend",
    surveyId: "survey-historical",
    surveyType: "rating",
    context: createContext("/syk/historisk", "desktop"),
    answers: [
      createRatingAnswer(
        "historical-rating",
        "Hvor nyttig var den historiske tjenesten?",
        rating,
      ),
    ],
    sensitiveDataRedacted: false,
  }));
}

/**
 * The same survey ID used by two apps at different times. The older app is
 * deliberately far away from the global latest response so an app-scoped
 * period lookup cannot accidentally pass by using global survey metadata.
 */
function generateSharedSurveyData(): FeedbackDto[] {
  const appPeriods = [
    {
      app: "dialogmote-frontend",
      pathname: "/dialogmote/historisk",
      dates: [
        "2021-04-01T09:00:00.000Z",
        "2021-04-02T09:00:00.000Z",
        "2021-04-03T09:00:00.000Z",
        "2021-04-04T09:00:00.000Z",
        "2021-04-05T09:00:00.000Z",
        "2021-04-06T09:00:00.000Z",
      ],
    },
    {
      app: "syfo-oppfolgingsplan-frontend",
      pathname: "/syk/delt-survey",
      dates: [
        "2025-11-10T09:00:00.000Z",
        "2025-11-11T09:00:00.000Z",
        "2025-11-12T09:00:00.000Z",
        "2025-11-13T09:00:00.000Z",
        "2025-11-14T09:00:00.000Z",
        "2025-11-15T09:00:00.000Z",
      ],
    },
  ] as const;

  return appPeriods.flatMap(({ app, pathname, dates }) =>
    dates.map((submittedAt, index) => ({
      id: `shared-${app}-${index + 1}`,
      submittedAt,
      app,
      surveyId: "survey-shared-apps",
      surveyType: "rating",
      context: createContext(pathname, "desktop"),
      answers: [
        createRatingAnswer(
          "shared-rating",
          "Hvor nyttig var den delte surveyen?",
          1 + (index % 5),
        ),
      ],
      sensitiveDataRedacted: false,
    })),
  );
}

export const mockFeedbackItems: FeedbackDto[] = [
  // ===========================================
  // 1. RATING SURVEY (type: "rating")
  // Standard feedback with rating + optional text
  // ===========================================
  ...generateSurveyData(120, {
    app: "syfo-oppfolgingsplan-frontend",
    surveyId: "survey-vurdering",
    basePath: "/syk/oppfolgingsplaner",
    topics: sykmeldtTopics,
    questions: {
      ratingLabel: "Er oppfølgingsplanen til hjelp for deg?",
      textLabel: "Legg gjerne til en begrunnelse",
    },
    // Showcase custom metadata fields - keys match what's returned by fetchMetadata mock
    metadataGenerator: () => ({
      abTest: Math.random() > 0.5 ? "A" : "B",
    }),
  }),

  // ===========================================
  // 2. TOP TASKS SURVEY (type: "topTasks")
  // Measures task completion + blockers + time
  // ===========================================
  ...generateTopTasksMockData(),

  // ===========================================
  // 3. DISCOVERY SURVEY (type: "discovery")
  // Open-ended "what did you come to do" analysis
  // ===========================================
  ...generateDiscoveryMockData(),

  // ===========================================
  // 4. TASK PRIORITY SURVEY (type: "taskPriority")
  // Vote-based task prioritization
  // ===========================================
  ...generateTaskPriorityMockData(),

  // ===========================================
  // 5. CUSTOM SURVEY (type: "custom")
  // Multi-field complex survey
  // ===========================================
  ...generateComplexSurveyData(),

  // ===========================================
  // 6. ORDERING SURVEY (type: "rating")
  // Dedicated for verifying per-field ordering in UI
  // ===========================================
  ...generateFieldStatsOrderingSurveyData(12),

  // ===========================================
  // 7. STARS RATING (type: "rating", variant: "stars")
  // 5-point star scale for satisfaction
  // ===========================================
  ...generateStarsRatingSurveyData(40),

  // ===========================================
  // 8. THUMBS RATING (type: "rating", variant: "thumbs")
  // 2-point yes/no for article helpfulness
  // ===========================================
  ...generateThumbsSurveyData(50),

  // ===========================================
  // 9. NPS SURVEY (type: "rating", variant: "nps")
  // 0-10 Net Promoter Score
  // ===========================================
  ...generateNpsSurveyData(60),

  // ===========================================
  // 10–11. E2E-ONLY FIXTURES
  // Historical and shared-app surveys used to verify response-period
  // selection. Kept out of the public demo because they are not realistic.
  // ===========================================
  ...(serverEnv.LUMI_E2E_FIXTURES === "true" ? generateE2eFixtureData() : []),
];

function generateE2eFixtureData(): FeedbackDto[] {
  return [
    ...generateHistoricalSurveyData(),
    ...generateSharedSurveyData(),
    ...generateAnalysisBudgetSurveyData(),
    ...[
      REDACTION_FIXTURE_NAMES.unmasked,
      ...REDACTION_FIXTURE_NAMES.desktop,
      ...REDACTION_FIXTURE_NAMES.mobile,
    ].map((name, index) => ({
      id: `redaction-${index}`,
      submittedAt: new Date().toISOString(),
      app: "syfo-oppfolgingsplan-frontend",
      surveyId: "survey-redaction",
      surveyType: "rating" as const,
      context: createContext("/maskering", "desktop"),
      answers: [
        createRatingAnswer("rating", "Hvor enkelt var det?", 4),
        createTextAnswer(
          "comment",
          "Hva fungerte bra?",
          `Skjemaet var enkelt å bruke.\r\nHilsen ${name}`,
        ),
      ],
      sensitiveDataRedacted: false,
    })),
  ];
}

/**
 * A Top Tasks survey with an answer every other day for the last 90 days,
 * for the mock's analysis budget (see `assertMockAnalysisBudget`). The two
 * tasks take turns and have about half the answers each.
 */
function generateAnalysisBudgetSurveyData(): FeedbackDto[] {
  const tasks = [
    { id: "lage-oppfolgingsplan", label: "Lage oppfølgingsplan" },
    { id: "forberede-dialogmote", label: "Forberede dialogmøte" },
  ];
  const outcomes = [
    { id: "yes", label: "Ja" },
    { id: "partial", label: "Delvis" },
    { id: "no", label: "Nei" },
  ];

  return Array.from({ length: 45 }, (_, index) => {
    const submittedAt = new Date();
    submittedAt.setUTCDate(submittedAt.getUTCDate() - index * 2);
    submittedAt.setUTCHours(10, 0, 0, 0);
    const task = tasks[index % tasks.length] ?? tasks[0];

    return {
      id: `analysegrense-${index + 1}`,
      submittedAt: submittedAt.toISOString(),
      app: "syfo-oppfolgingsplan-frontend",
      surveyId: MOCK_ANALYSIS_BUDGET_SURVEY_ID,
      surveyType: "topTasks",
      context: createContext("/syk/oppfolgingsplaner", "desktop"),
      answers: [
        createSingleChoiceAnswer(
          SPECIALIZED_SURVEY_FIELD_IDS.task,
          "Hva prøvde du å gjøre?",
          task.id,
          undefined,
          tasks,
        ),
        createSingleChoiceAnswer(
          SPECIALIZED_SURVEY_FIELD_IDS.success,
          "Klarte du det?",
          index % 3 === 0 ? "no" : "yes",
          undefined,
          outcomes,
        ),
      ],
      sensitiveDataRedacted: false,
    };
  });
}

export * from "./helpers"; // export helpers if needed by tests

// ============================================
// Feedback filtering and pagination
// ============================================

import { filterByTextResponse, isLowRating } from "./helpers";

function applyFilters(
  items: FeedbackDto[],
  params: URLSearchParams,
): FeedbackDto[] {
  let filtered = [...items];

  const app = params.get("app");
  const fromDate = params.get("fromDate");
  const toDate = params.get("toDate");
  const query = params.get("query");
  const surveyId = params.get("surveyId");
  const lowRating = params.get("lowRating");
  const pathname = params.get("pathname");
  const deviceType = params.get("deviceType");
  const tag = params.get("tag");
  const theme = params.get("theme");
  const segment = params.get("segment");
  const rating = params.get("rating");

  if (app) {
    filtered = filtered.filter((item) => item.app === app);
  }
  if (fromDate) {
    filtered = filtered.filter((item) => item.submittedAt >= fromDate);
  }
  if (toDate) {
    filtered = filtered.filter(
      (item) => item.submittedAt <= `${toDate}T23:59:59Z`,
    );
  }
  filtered = filterByTextResponse(
    filtered,
    params.get("textResponse"),
    params.get("hasText") === "true",
  );
  // "Wall of Shame" - filter for low ratings, see isLowRating
  if (lowRating === "true") {
    filtered = filtered.filter((item) => {
      const ratingAnswer = item.answers.find((a) => a.fieldType === "RATING");
      if (ratingAnswer && ratingAnswer.value.type === "rating") {
        return isLowRating(ratingAnswer.value);
      }
      return false;
    });
  }
  if (pathname) {
    filtered = filtered.filter((item) =>
      item.context?.pathname?.includes(pathname),
    );
  }
  if (deviceType) {
    filtered = filtered.filter(
      (item) => item.context?.deviceType === deviceType,
    );
  }
  if (query) {
    const search = query.toLowerCase();
    filtered = filtered.filter(
      (item) =>
        item.answers.some(
          ({ value }) =>
            value.type === "text" && value.text.toLowerCase().includes(search),
        ) || item.tags?.some((tag) => tag.toLowerCase().includes(search)),
    );
  }
  if (surveyId) {
    filtered = filtered.filter((item) => item.surveyId === surveyId);
  }

  const ratingFilters = Object.entries(parseRatingParam(rating ?? undefined));
  if (ratingFilters.length > 0) {
    filtered = filtered.filter((item) =>
      ratingFilters.every(([fieldId, ratingValue]) => {
        const parsed = Number.parseInt(ratingValue, 10);
        if (Number.isNaN(parsed)) {
          return false;
        }

        return item.answers.some(
          (answer) =>
            answer.fieldType === "RATING" &&
            answer.fieldId === fieldId &&
            answer.value.type === "rating" &&
            answer.value.rating === parsed,
        );
      }),
    );
  }

  const choice = params.get("choice");
  const choiceFilters = Object.entries(parseChoiceParam(choice ?? undefined));
  if (choiceFilters.length > 0) {
    filtered = filtered.filter((item) =>
      choiceFilters.every(([fieldId, optionId]) =>
        item.answers.some((answer) => {
          if (answer.fieldId !== fieldId) return false;
          if (
            answer.fieldType === "SINGLE_CHOICE" &&
            answer.value.type === "singleChoice"
          ) {
            return answer.value.selectedOptionId === optionId;
          }
          if (
            answer.fieldType === "MULTI_CHOICE" &&
            answer.value.type === "multiChoice"
          ) {
            return answer.value.selectedOptionIds.includes(optionId);
          }
          return false;
        }),
      ),
    );
  }

  // Filter by tags (supports both item.tags array and metadata key:value format)
  if (tag) {
    const tagList = tag.split(",").map((t) => t.trim());
    filtered = filtered.filter((item) => {
      // Check item.tags array (simple string tags)
      if (item.tags?.some((tag) => tagList.includes(tag))) {
        return true;
      }
      // Check metadata (key:value tags like "abTest:A")
      for (const tagFilter of tagList) {
        if (tagFilter.includes(":")) {
          const [key, value] = tagFilter.split(":");
          if (item.metadata?.[key] === value) {
            return true;
          }
        }
      }
      return false;
    });
  }

  // Filter by theme
  if (theme) {
    filtered = applyFeedbackFilters(filtered, { theme });
  }

  // Filter by segment (context.tags format: "key:value,key:value")
  if (segment) {
    const segmentFilters = segment.split(",").map((s) => {
      const [key, value] = s.split(":");
      return { key, value };
    });
    filtered = filtered.filter((item) => {
      if (!item.metadata) return false;
      return segmentFilters.every(
        (filter) => item.metadata?.[filter.key] === filter.value,
      );
    });
  }

  const phrase = params.get("phrase");
  if (phrase) {
    filtered = applyFeedbackFilters(filtered, { phrase });
  }

  // Sort by date descending
  filtered.sort(
    (a, b) =>
      new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime(),
  );

  return filtered;
}

export function filterFeedback(
  items: FeedbackDto[],
  params: URLSearchParams,
): FeedbackPage {
  const filtered = applyFilters(items, params);

  // Paginate
  const page = Number.parseInt(params.get("page") || "0", 10);
  const size = Number.parseInt(params.get("size") || "20", 10);
  const start = page * size;
  const content = filtered.slice(start, start + size);

  return {
    content,
    totalPages: Math.ceil(filtered.length / size),
    totalElements: filtered.length,
    size,
    number: page,
    hasNext: start + size < filtered.length,
    hasPrevious: page > 0,
  };
}

// ============================================
// Public API
// ============================================

export function getMockStats(params: URLSearchParams): FeedbackStats {
  return calculateStats(getMockAnalyticsItems(params), params);
}

export function getMockQuestionTrend(
  params: URLSearchParams,
  fieldId: string,
  interval: import("~/types/api").QuestionTrendInterval,
) {
  return calculateQuestionTrend(
    getMockAnalyticsItems(params),
    params,
    fieldId,
    interval,
  );
}

export function getMockFeedback(params: URLSearchParams): FeedbackPage {
  return filterFeedback(getMockAnalyticsItems(params), params);
}

/**
 * Mock team without any answers, for the onboarding empty state. Open the
 * dashboard with `?team=team-ny` to see it.
 */
export const MOCK_EMPTY_TEAM = "team-ny";

/**
 * Only local mock mode (dev server and e2e) has the empty team. The public
 * demo runs mock mode on Nais, where `NAIS_CLUSTER_NAME` is set, and keeps
 * one team.
 */
export function hasMockEmptyTeam(): boolean {
  return !serverEnv.NAIS_CLUSTER_NAME;
}

export function getMockTeams(): TeamsAndApps {
  return {
    teams: {
      "team-esyfo": ["syfo-oppfolgingsplan-frontend", "dialogmote-frontend"],
      ...(hasMockEmptyTeam() ? { [MOCK_EMPTY_TEAM]: [] } : {}),
    },
  };
}

export function getMockTags(team?: string): string[] {
  // Return actual tags used in the feedback, not surveyIds
  const allTags = new Set<string>();
  for (const item of getMockItemsForTeam(team)) {
    if (item.tags) {
      for (const tag of item.tags) {
        allTags.add(tag);
      }
    }
  }
  return Array.from(allTags).sort();
}

export function getMockTopTasksStats(
  params: URLSearchParams,
): TopTasksResponse {
  return calculateTopTasksStats(getMockAnalyticsItems(params), params);
}

export function getMockDiscoveryStats(
  params: URLSearchParams,
): DiscoveryResponse {
  return calculateDiscoveryStats(getMockAnalyticsItems(params), params);
}

export function getMockTaskPriorityStats(
  params: URLSearchParams,
): TaskPriorityResponse {
  return calculateTaskPriorityStats(getMockAnalyticsItems(params), params);
}

export function getMockBlockerStats(params: URLSearchParams): BlockerResponse {
  return calculateBlockerStats(getMockAnalyticsItems(params), params);
}

export function getMockSurveyTypeDistribution(
  team?: string,
  includeArchived = false,
): {
  totalSurveys: number;
  distribution: { type: string; count: number; percentage: number }[];
} {
  const typeCounts: Record<string, number> = {};
  const seenSurveys = new Set<string>();

  for (const item of filterMockArchiveVisibility(
    getMockItemsForTeam(team),
    includeArchived,
  )) {
    const surveyId = item.surveyId;
    if (seenSurveys.has(surveyId)) continue;
    seenSurveys.add(surveyId);

    const surveyType = item.surveyType || "custom";
    typeCounts[surveyType] = (typeCounts[surveyType] || 0) + 1;
  }

  const totalSurveys = seenSurveys.size;
  const distribution = Object.entries(typeCounts)
    .map(([type, count]) => ({
      type,
      count,
      percentage:
        totalSurveys > 0 ? Math.round((count / totalSurveys) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  return { totalSurveys, distribution };
}

const MOCK_TEAM_BY_APP: Record<string, string> = {
  "syfo-oppfolgingsplan-frontend": "team-esyfo",
  "dialogmote-frontend": "team-esyfo",
  "nav-no-frontend": "team-esyfo",
};

function getMockItemsForTeam(team?: string): FeedbackDto[] {
  const resolvedTeam = team ?? "team-esyfo";

  return mockFeedbackItems.filter((item) => {
    const app = item.app ?? "unknown";
    return (MOCK_TEAM_BY_APP[app] ?? "team-esyfo") === resolvedTeam;
  });
}

export function getMockSurveysByApp(
  team?: string,
  textOnly = false,
): Record<string, string[]> {
  const surveysByApp: Record<string, string[]> = {};
  const hiddenSurveyIds = new Set(["survey-ordering"]);

  for (const item of getMockItemsForTeam(team)) {
    const app = item.app || "unknown";
    const surveyId = item.surveyId;

    if (hiddenSurveyIds.has(surveyId)) continue;
    if (textOnly && !item.answers.some((answer) => answer.fieldType === "TEXT"))
      continue;

    if (!surveysByApp[app]) {
      surveysByApp[app] = [];
    }
    if (surveyId && !surveysByApp[app].includes(surveyId)) {
      surveysByApp[app].push(surveyId);
    }
  }

  return surveysByApp;
}

/**
 * Get filter bootstrap data for mock mode.
 * Provides all data needed for FilterBar dropdowns.
 */
// Mutable so mock archive/restore behaves like the real backend in demo mode.
// survey-thumbs starts archived to showcase the "Vis arkiverte" toggle.
const mockSurveyMeta: Record<string, { archivedAt: string | null }> = {
  "survey-thumbs": { archivedAt: "2026-07-01T10:00:00.000Z" },
};

export function filterMockArchiveVisibility(
  items: FeedbackDto[],
  includeArchived: boolean,
): FeedbackDto[] {
  if (includeArchived) return items;
  return items.filter(
    (item) => mockSurveyMeta[item.surveyId]?.archivedAt == null,
  );
}

function getMockAnalyticsItems(params: URLSearchParams): FeedbackDto[] {
  return filterMockArchiveVisibility(
    getMockItemsForTeam(params.get("team") ?? undefined),
    params.get("includeArchived") === "true",
  );
}

export function archiveMockSurvey(surveyId: string): {
  surveyId: string;
  archivedAt: string | null;
  archivedBy: string | null;
} {
  const existing = mockSurveyMeta[surveyId];
  if (!existing || existing.archivedAt == null) {
    mockSurveyMeta[surveyId] = { archivedAt: new Date().toISOString() };
  }
  return {
    surveyId,
    archivedAt: mockSurveyMeta[surveyId].archivedAt,
    archivedBy: "Z999999",
  };
}

export function unarchiveMockSurvey(surveyId: string): void {
  if (mockSurveyMeta[surveyId]) {
    mockSurveyMeta[surveyId] = { archivedAt: null };
  }
}

interface MockSurveyMetaEntry {
  archivedAt: string | null;
  firstSubmissionAt?: string;
  lastSubmissionAt?: string;
}

export function getMockFilterBootstrap(team?: string): {
  generatedAt: string;
  selectedTeam: string;
  availableTeams: string[];
  deviceTypes: string[];
  apps: string[];
  surveysByApp: Record<string, string[]>;
  tags: string[];
  surveyMeta: Record<string, MockSurveyMetaEntry>;
  surveyMetaByApp?: Record<string, Record<string, MockSurveyMetaEntry>>;
} {
  const isEmptyTeam = team === MOCK_EMPTY_TEAM && hasMockEmptyTeam();
  const selectedTeam = isEmptyTeam ? MOCK_EMPTY_TEAM : "team-esyfo";
  // Like the backend, the selected team is always one of the available teams.
  const availableTeams = isEmptyTeam
    ? ["team-esyfo", MOCK_EMPTY_TEAM]
    : ["team-esyfo"];

  const surveysByApp = getMockSurveysByApp(selectedTeam);
  const apps = Object.keys(surveysByApp).sort();
  const tags = getMockTags(selectedTeam);

  // Mirrors the backend's MIN/MAX(opprettet)-per-survey aggregation.
  const firstSubmissionBySurvey: Record<string, string> = {};
  const lastSubmissionBySurvey: Record<string, string> = {};
  const submissionBoundsByApp: Record<
    string,
    Record<string, { firstSubmissionAt: string; lastSubmissionAt: string }>
  > = {};
  for (const item of getMockItemsForTeam(selectedTeam)) {
    if (!item.surveyId) continue;
    const currentFirst = firstSubmissionBySurvey[item.surveyId];
    const currentLast = lastSubmissionBySurvey[item.surveyId];
    if (!currentFirst || item.submittedAt < currentFirst) {
      firstSubmissionBySurvey[item.surveyId] = item.submittedAt;
    }
    if (!currentLast || item.submittedAt > currentLast) {
      lastSubmissionBySurvey[item.surveyId] = item.submittedAt;
    }

    const app = item.app || "unknown";
    if (!submissionBoundsByApp[app]) {
      submissionBoundsByApp[app] = {};
    }
    const boundsBySurvey = submissionBoundsByApp[app];
    const currentBounds = boundsBySurvey[item.surveyId];
    if (!currentBounds) {
      boundsBySurvey[item.surveyId] = {
        firstSubmissionAt: item.submittedAt,
        lastSubmissionAt: item.submittedAt,
      };
    } else {
      if (item.submittedAt < currentBounds.firstSubmissionAt) {
        currentBounds.firstSubmissionAt = item.submittedAt;
      }
      if (item.submittedAt > currentBounds.lastSubmissionAt) {
        currentBounds.lastSubmissionAt = item.submittedAt;
      }
    }
  }

  const surveyMeta: Record<string, MockSurveyMetaEntry> = {};
  for (const [surveyId, lastSubmissionAt] of Object.entries(
    lastSubmissionBySurvey,
  )) {
    surveyMeta[surveyId] = {
      archivedAt: null,
      firstSubmissionAt: firstSubmissionBySurvey[surveyId],
      lastSubmissionAt,
    };
  }
  // Archive metadata in mock mode belongs to the demo team's surveys.
  for (const [surveyId, meta] of Object.entries(
    isEmptyTeam ? {} : mockSurveyMeta,
  )) {
    surveyMeta[surveyId] = {
      ...(surveyMeta[surveyId] ?? {}),
      archivedAt: meta.archivedAt,
    };
  }

  const surveyMetaByApp: Record<
    string,
    Record<string, MockSurveyMetaEntry>
  > = {};
  for (const [app, boundsBySurvey] of Object.entries(submissionBoundsByApp)) {
    surveyMetaByApp[app] = {};
    for (const [surveyId, bounds] of Object.entries(boundsBySurvey)) {
      surveyMetaByApp[app][surveyId] = {
        archivedAt: mockSurveyMeta[surveyId]?.archivedAt ?? null,
        firstSubmissionAt: bounds.firstSubmissionAt,
        lastSubmissionAt: bounds.lastSubmissionAt,
      };
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    selectedTeam,
    availableTeams,
    deviceTypes: ["mobile", "tablet", "desktop"],
    apps,
    surveysByApp,
    tags,
    surveyMeta,
    surveyMetaByApp,
  };
}

// Delete all feedback for a survey (mock implementation)
export function deleteMockSurvey(surveyId: string): {
  deletedCount: number;
  surveyId: string;
} {
  const initialLength = mockFeedbackItems.length;

  // Filter out items with matching surveyId
  const itemsToKeep = mockFeedbackItems.filter(
    (item) => item.surveyId !== surveyId,
  );
  const deletedCount = initialLength - itemsToKeep.length;

  // Replace the array contents (mutate in place since it's a module-level variable)
  mockFeedbackItems.length = 0;
  mockFeedbackItems.push(...itemsToKeep);

  console.log(`[Mock] Deleted ${deletedCount} items for survey "${surveyId}"`);

  return { deletedCount, surveyId };
}

// Permanently mask selected text using the same optimistic concurrency contract as the API.
export async function redactMockFeedback(
  input: RedactFeedbackInput,
): Promise<void> {
  const item = getMockItemsForTeam(input.team).find(
    (item) => item.id === input.id,
  );
  const fail = (status: number, type: ErrorType, message: string): never => {
    throw new ApiErrorException({
      status,
      type,
      message,
      timestamp: new Date().toISOString(),
    });
  };
  if (!item)
    return fail(404, ErrorType.NOT_FOUND, "Fant ikke tilbakemeldingen.");
  const answers = item.answers.filter(
    (answer) => answer.fieldId === input.fieldId,
  );
  const answer = answers[0];
  if (
    answers.length !== 1 ||
    answer?.fieldType !== "TEXT" ||
    answer.value.type !== "text"
  ) {
    fail(400, ErrorType.BAD_REQUEST, "Velg ett eksisterende fritekstsvar.");
  }
  if (answer.value.type !== "text") return;
  const current = answer.value.text;
  const hash = await textRedactionHash(current);
  if (hash !== input.expectedTextHash || answer.value.text !== current) {
    fail(
      409,
      ErrorType.CONFLICT,
      "Svaret er endret. Last det inn på nytt før du maskerer.",
    );
  }
  const redacted = redactTextPreview(current, input.ranges);
  if (redacted === current) {
    return fail(400, ErrorType.BAD_REQUEST, "Velg tekst som skal fjernes.");
  }
  answer.value.text = redacted;
  item.sensitiveDataRedacted = true;
}

// Delete single feedback item (mock implementation)
export function deleteMockFeedback(id: string): boolean {
  const initialLength = mockFeedbackItems.length;

  // Filter out item with matching id
  const itemsToKeep = mockFeedbackItems.filter((item) => item.id !== id);
  const deleted = initialLength !== itemsToKeep.length;

  // Replace the array contents
  mockFeedbackItems.length = 0;
  mockFeedbackItems.push(...itemsToKeep);

  console.log(`[Mock] ${deleted ? "Deleted" : "Not found"} feedback "${id}"`);

  return deleted;
}

/**
 * Calculate actual context tags from mock data for a specific survey.
 * Returns real counts that match what the segment filter will produce.
 */
export function getMockContextTags(
  surveyId: string,
  team: string | undefined,
  maxCardinality = 15,
  task?: string,
  segment?: string,
  fromDate?: string,
  toDate?: string,
  deviceType?: string,
  hasText = false,
  lowRating = false,
  textResponse?: string,
): Record<string, { value: string; count: number }[]> {
  // Filter items by surveyId (and team)
  let surveyItems = getMockItemsForTeam(team).filter(
    (item) => item.surveyId === surveyId,
  );

  // Period filter (must match the feedback filtering logic)
  if (fromDate) {
    surveyItems = surveyItems.filter((item) => item.submittedAt >= fromDate);
  }
  if (toDate) {
    surveyItems = surveyItems.filter(
      (item) => item.submittedAt <= `${toDate}T23:59:59Z`,
    );
  }

  // Device type filter
  if (deviceType) {
    surveyItems = surveyItems.filter(
      (item) => item.context?.deviceType === deviceType,
    );
  }

  surveyItems = filterByTextResponse(surveyItems, textResponse, hasText);

  // Low rating filter, see isLowRating
  if (lowRating) {
    surveyItems = surveyItems.filter((item) => {
      const ratingAnswer = item.answers.find((a) => a.fieldType === "RATING");
      if (ratingAnswer && ratingAnswer.value.type === "rating") {
        return isLowRating(ratingAnswer.value);
      }
      return false;
    });
  }

  // Task filter: use the stable option id so label edits keep one history.
  if (task) {
    surveyItems = surveyItems.filter((item) => {
      if (item.surveyType !== "topTasks") return false;

      const taskAnswer = item.answers.find(
        (a) => a.fieldId === SPECIALIZED_SURVEY_FIELD_IDS.task,
      );
      if (taskAnswer?.fieldType !== "SINGLE_CHOICE") return false;

      return taskAnswer.value.selectedOptionId === task;
    });
  }

  // Segment filter (format: "key:value,key:value")
  if (segment) {
    const segmentFilters = segment.split(",").map((s) => {
      const [key, value] = s.split(":");
      return { key, value };
    });

    surveyItems = surveyItems.filter((item) => {
      if (!item.metadata) return false;
      return segmentFilters.every(
        (filter) => item.metadata?.[filter.key] === filter.value,
      );
    });
  }

  // Build context tag counts from actual metadata
  const tagCounts: Record<string, Map<string, number>> = {};

  for (const item of surveyItems) {
    if (!item.metadata) continue;

    for (const [key, value] of Object.entries(item.metadata)) {
      if (!tagCounts[key]) {
        tagCounts[key] = new Map();
      }
      tagCounts[key].set(value, (tagCounts[key].get(value) || 0) + 1);
    }
  }

  // Convert to response format and apply cardinality filter
  const result: Record<string, { value: string; count: number }[]> = {};

  for (const [key, valueMap] of Object.entries(tagCounts)) {
    // Skip high-cardinality keys (like IDs)
    if (valueMap.size > maxCardinality) continue;

    result[key] = Array.from(valueMap.entries())
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => b.count - a.count); // Sort by count descending
  }

  return result;
}
