import { describe, expect, it } from "vitest";
import {
  CreateSurveyAuthoringProjectSchema,
  FLOATING_PANEL_PRESENTATION,
  isDraftAnswer,
  isRevisionAnswer,
  SaveSurveyAuthoringDraftSchema,
  SurveyAuthoringProjectAnswerSchema,
  SurveyAuthoringRevisionAnswerSchema,
  type SurveyPresentation,
  SurveyPresentationSchema,
  savedAsSent,
  withPresentation,
  withStoredPresentation,
} from "../surveyAuthoring";

describe("survey authoring input contracts", () => {
  const document = {
    authoringSchemaVersion: 1,
    pages: [
      {
        id: "page-1",
        questions: [
          { id: "rating", type: "rating", prompt: "Hvordan gikk det?" },
        ],
      },
    ],
  };

  it("accepts a V1 authoring document", () => {
    expect(
      CreateSurveyAuthoringProjectSchema.parse({
        team: "team-a",
        name: "Utkast",
        surveyId: "survey-1",
        document,
        presentation: FLOATING_PANEL_PRESENTATION,
      }).document,
    ).toEqual(document);
  });

  it("accepts requests without a presentation from a page opened before the choice existed", () => {
    // Such a page saves its draft without the choice, and the API keeps the
    // stored one. A new project is the floating panel.
    expect(
      CreateSurveyAuthoringProjectSchema.parse({
        team: "team-a",
        name: "Utkast",
        surveyId: "survey-1",
        document,
      }).presentation,
    ).toBeUndefined();
    expect(
      SaveSurveyAuthoringDraftSchema.parse({
        team: "team-a",
        projectId: crypto.randomUUID(),
        expectedVersion: 3,
        name: "Utkast",
        surveyId: "survey-1",
        document,
      }).presentation,
    ).toBeUndefined();
  });

  it("rejects unsupported authoring versions and invalid locks", () => {
    expect(() =>
      CreateSurveyAuthoringProjectSchema.parse({
        team: "team-a",
        name: "Utkast",
        surveyId: "survey-1",
        document: { authoringSchemaVersion: 2 },
      }),
    ).toThrow();

    expect(() =>
      SaveSurveyAuthoringDraftSchema.parse({
        team: "team-a",
        projectId: crypto.randomUUID(),
        expectedVersion: 0,
        name: "Utkast",
        surveyId: "survey-1",
        document,
        presentation: FLOATING_PANEL_PRESENTATION,
      }),
    ).toThrow();
  });
});

describe("survey presentation", () => {
  it("accepts the two display modes and requires a known mode", () => {
    for (const mode of ["inline", "dock"]) {
      expect(SurveyPresentationSchema.parse({ mode })).toEqual({ mode });
    }
    for (const invalid of [{}, { mode: "popup" }, null]) {
      expect(SurveyPresentationSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it("shows a response without presentation as the floating panel, and says the choice is unknown", () => {
    // An API from before the choice existed sends no presentation.
    const fromOlderApi: { id: string; presentation?: SurveyPresentation } = {
      id: "p1",
    };
    const read = withPresentation(fromOlderApi);
    expect(read).toEqual({
      id: "p1",
      presentation: FLOATING_PANEL_PRESENTATION,
      presentationUnknown: true,
    });
    // Read twice, on the server and in the browser, it stays unknown.
    expect(withPresentation(read)).toEqual(read);

    const inline = { mode: "inline" as const };
    const known = withPresentation({ presentation: inline });
    expect(known.presentation).toBe(inline);
    expect(known).not.toHaveProperty("presentationUnknown");
  });
});

describe("isDraftAnswer", () => {
  const draft = {
    id: "p1",
    team: "team-a",
    name: "Utkast",
    surveyId: "survey-1",
    document: {
      authoringSchemaVersion: 1,
      pages: [{ id: "side", questions: [] }],
    },
    draftVersion: 2,
  };

  it("knows the draft it asked for", () => {
    expect(isDraftAnswer(draft, "team-a", "p1")).toBe(true);
  });

  it("refuses another draft, a page from a proxy and a draft without pages", () => {
    expect(isDraftAnswer(draft, "team-a", "p2")).toBe(false);
    expect(isDraftAnswer(draft, "team-b", "p1")).toBe(false);
    expect(
      isDraftAnswer(
        new Response("<!doctype html><title>Logg inn</title>", {
          headers: { "content-type": "text/html" },
        }),
        "team-a",
        "p1",
      ),
    ).toBe(false);
    expect(isDraftAnswer(null, "team-a", "p1")).toBe(false);
    expect(isDraftAnswer("<html>", "team-a", "p1")).toBe(false);
    expect(
      isDraftAnswer(
        { ...draft, document: { authoringSchemaVersion: 1, pages: [] } },
        "team-a",
        "p1",
      ),
    ).toBe(false);
    expect(isDraftAnswer({ ...draft, draftVersion: "2" }, "team-a", "p1")).toBe(
      false,
    );
  });
});

describe("isRevisionAnswer", () => {
  const revision = {
    id: "r1",
    projectId: "p1",
    revisionNumber: 1,
    draftVersion: 3,
  };

  it("knows a version shared from the draft", () => {
    expect(isRevisionAnswer(revision, "p1", 3)).toBe(true);
  });

  it("refuses a version of another draft and a page from a proxy", () => {
    expect(isRevisionAnswer(revision, "p2", 3)).toBe(false);
    expect(isRevisionAnswer({ ...revision, id: undefined }, "p1", 3)).toBe(
      false,
    );
    expect(isRevisionAnswer("<html>", "p1", 3)).toBe(false);
  });

  it("refuses a version shared from another draft version", () => {
    expect(isRevisionAnswer(revision, "p1", 4)).toBe(false);
    expect(isRevisionAnswer(revision, "p1", 2)).toBe(false);
  });
});

describe("answers to a write", () => {
  const document = {
    authoringSchemaVersion: 1,
    pages: [{ id: "side", questions: [] }],
  };
  const inline = { mode: "inline" };
  const project = {
    id: "p1",
    team: "team-a",
    name: "Utkast",
    surveyId: "survey-1",
    document,
    presentation: inline,
    draftVersion: 2,
    createdAt: "2026-11-01T10:00:00Z",
    updatedAt: "2026-11-02T10:00:00Z",
  };
  const revision = {
    id: "r1",
    projectId: "p1",
    revisionNumber: 1,
    draftVersion: 2,
    name: "Utkast",
    surveyId: "survey-1",
    document,
    presentation: inline,
    documentHash: "a",
    definitionHash: "b",
    createdBy: "Z123456",
    createdAt: "2026-11-02T10:00:00Z",
  };

  it("reads a saved draft and a shared version, also from an API from before the choice existed", () => {
    expect(SurveyAuthoringProjectAnswerSchema.parse(project)).toEqual(project);
    expect(SurveyAuthoringRevisionAnswerSchema.parse(revision)).toEqual(
      revision,
    );
    const { presentation: _, ...withoutChoice } = project;
    expect(
      SurveyAuthoringProjectAnswerSchema.parse(withoutChoice).presentation,
    ).toBeUndefined();
  });

  it("refuses an answer that breaks the contract", () => {
    for (const schema of [
      SurveyAuthoringProjectAnswerSchema,
      SurveyAuthoringRevisionAnswerSchema,
    ]) {
      expect(schema.safeParse(null).success).toBe(false);
      expect(schema.safeParse([]).success).toBe(false);
    }
    expect(
      SurveyAuthoringProjectAnswerSchema.safeParse({
        ...project,
        draftVersion: "2",
      }).success,
    ).toBe(false);
    expect(
      SurveyAuthoringRevisionAnswerSchema.safeParse({
        ...revision,
        presentation: { mode: "popup" },
      }).success,
    ).toBe(false);
  });
});

describe("savedAsSent", () => {
  const inline = { mode: "inline" as const };

  it("is true when the server holds the choice that was sent, as the API stores it", () => {
    expect(savedAsSent(inline, { presentation: inline })).toBe(true);
  });

  it("is false when a server from before the choice existed kept the old one", () => {
    // The old server leaves the choice out, and the API keeps the panel.
    expect(
      savedAsSent(inline, { presentation: FLOATING_PANEL_PRESENTATION }),
    ).toBe(false);
    // An API from before the choice existed says nothing about it.
    const fromOlderApi: { id: string; presentation?: SurveyPresentation } = {
      id: "p1",
    };
    expect(
      savedAsSent(FLOATING_PANEL_PRESENTATION, withPresentation(fromOlderApi)),
    ).toBe(false);
    expect(savedAsSent(FLOATING_PANEL_PRESENTATION, {})).toBe(false);
  });
});

describe("withStoredPresentation", () => {
  const inline = { mode: "inline" as const };

  it("keeps the choice the answer holds", () => {
    expect(
      withStoredPresentation(
        { id: "p1", presentation: FLOATING_PANEL_PRESENTATION },
        inline,
      ),
    ).toEqual({ id: "p1", presentation: FLOATING_PANEL_PRESENTATION });
  });

  it("gives an answer without the choice the stored one, which an API from before the choice existed keeps", () => {
    const fromOlderApi: { id: string; presentation?: SurveyPresentation } = {
      id: "p1",
    };
    const saved = withStoredPresentation(fromOlderApi, inline);
    expect(saved).toEqual({ id: "p1", presentation: inline });
    expect(savedAsSent(inline, saved)).toBe(true);
    expect(savedAsSent(FLOATING_PANEL_PRESENTATION, saved)).toBe(false);

    // The new server marks such an answer before the browser reads it.
    expect(
      withStoredPresentation(withPresentation(fromOlderApi), inline),
    ).toEqual({ id: "p1", presentation: inline });
  });
});
