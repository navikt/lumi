import type { SurveyDocumentV1 } from "@navikt/lumi-survey";
import { describe, expect, it } from "vitest";
import type { SurveyPresentation } from "~/types/surveyAuthoring";
import {
  analyticalStructure,
  createRevisionMarkdown,
  describeRevisionChanges,
  serializeSurveyDocumentJson,
  serializeSurveyDocumentTypeScript,
  serializeSurveyEmbedExample,
} from "../surveyRevision";

const FLOATING_PANEL: SurveyPresentation = {
  mode: "dock",
};

/** What a shared version holds: the document and where it is shown. */
const shared = (
  document: SurveyDocumentV1,
  presentation: SurveyPresentation = FLOATING_PANEL,
) => ({ document, presentation });

const document: SurveyDocumentV1 = {
  authoringSchemaVersion: 1,
  type: "rating",
  pages: [
    {
      id: "opplevelse",
      title: "Opplevelsen",
      questions: [
        {
          id: "rating",
          type: "rating",
          prompt: "Hvordan gikk det?",
          required: true,
        },
      ],
    },
  ],
};

describe("describeRevisionChanges for screens", () => {
  it("describes intro and success screen changes", () => {
    const withIntro: SurveyDocumentV1 = {
      ...document,
      intro: { title: "Velkommen" },
    };
    const withChangedIntro: SurveyDocumentV1 = {
      ...document,
      intro: { title: "Hei!" },
    };
    const withSuccess: SurveyDocumentV1 = {
      ...document,
      success: { title: "Takk!" },
    };

    expect(
      describeRevisionChanges(shared(withIntro), shared(document)),
    ).toContain("Velkomstside er lagt til.");
    expect(
      describeRevisionChanges(shared(document), shared(withIntro)),
    ).toContain("Velkomstside er fjernet.");
    expect(
      describeRevisionChanges(shared(withChangedIntro), shared(withIntro)),
    ).toContain("Velkomstsiden er endret.");
    expect(
      describeRevisionChanges(shared(withSuccess), shared(document)),
    ).toContain("Bekreftelse etter innsending er lagt til.");
    expect(
      describeRevisionChanges(shared(document), shared(withSuccess)),
    ).toContain("Bekreftelse etter innsending er fjernet.");
  });
});

describe("survey revision exports", () => {
  it("serializes deterministic JSON and TypeScript", () => {
    const json = serializeSurveyDocumentJson(document);
    expect(JSON.parse(json)).toEqual(document);
    expect(json.indexOf("authoringSchemaVersion")).toBeLessThan(
      json.indexOf("pages"),
    );
    const reorderedKeys = {
      pages: document.pages,
      type: document.type,
      authoringSchemaVersion: 1,
    } as SurveyDocumentV1;
    expect(serializeSurveyDocumentJson(reorderedKeys)).toBe(json);

    const typescript = serializeSurveyDocumentTypeScript(document);
    expect(typescript).toContain(
      'import type { SurveyDocumentV1 } from "@navikt/lumi-survey";',
    );
    expect(typescript).toContain("satisfies SurveyDocumentV1;");
    expect(typescript).toContain(json.trim());
  });

  it("normalizes analytical order and rating defaults", () => {
    const reordered: SurveyDocumentV1 = {
      ...document,
      pages: [
        {
          ...document.pages[0],
          questions: [
            {
              id: "rating",
              type: "rating",
              prompt: "Hvordan gikk det?",
              required: true,
              variant: "emoji",
            },
          ],
        },
      ],
    };
    expect(analyticalStructure(reordered)).toBe(analyticalStructure(document));
  });

  it("treats the multi-choice limit as analysis structure", () => {
    const withLimit = (maxSelections: number): SurveyDocumentV1 => ({
      authoringSchemaVersion: 1,
      type: "custom",
      pages: [
        {
          id: "valg",
          questions: [
            {
              id: "prioriteringer",
              type: "multiChoice",
              prompt: "Hva er viktigst?",
              options: [
                { value: "a", label: "A" },
                { value: "b", label: "B" },
              ],
              maxSelections,
            },
          ],
        },
      ],
    });

    expect(analyticalStructure(withLimit(1))).not.toBe(
      analyticalStructure(withLimit(2)),
    );
    const base = withLimit(1);
    const baseQuestion = base.pages[0].questions[0];
    if (baseQuestion.type !== "multiChoice") {
      throw new Error("Testoppsettet må inneholde et flervalgsspørsmål");
    }
    const presentationChanged: SurveyDocumentV1 = {
      ...base,
      pages: [
        {
          ...base.pages[0],
          questions: [
            {
              ...baseQuestion,
              randomize: true,
              variant: "combobox",
            },
          ],
        },
      ],
    };
    expect(analyticalStructure(presentationChanged)).toBe(
      analyticalStructure(base),
    );
  });

  it("describes content changes without treating them as publication state", () => {
    const changed: SurveyDocumentV1 = {
      ...document,
      pages: [
        {
          ...document.pages[0],
          title: "Ny sidetittel",
          questions: [
            {
              ...document.pages[0].questions[0],
              prompt: "Hvordan opplevde du dette?",
            },
          ],
        },
      ],
    };

    expect(describeRevisionChanges(shared(changed), shared(document))).toEqual([
      "Tittel eller beskrivelse er endret på 1 side(r).",
      "Teksten er endret i 1 spørsmål.",
    ]);
    expect(describeRevisionChanges(shared(document))).toEqual([
      "Første delte versjon i prosjektet.",
    ]);
  });

  it("creates a portable markdown link", () => {
    const revision = {
      id: "00000000-0000-4000-8000-000000000001",
      projectId: "00000000-0000-4000-8000-000000000002",
      revisionNumber: 3,
      draftVersion: 7,
      name: "Kvittering",
      surveyId: "kvittering-v1",
      document,
      presentation: FLOATING_PANEL,
      documentHash: "a".repeat(64),
      definitionHash: "b".repeat(64),
      createdBy: "A123456",
      createdAt: "2026-08-16T12:00:00Z",
    };
    const markdown = createRevisionMarkdown(
      revision,
      "https://lumi.example/revision/1",
    );

    expect(markdown).toBe(
      "[Kvittering – versjon 3](https://lumi.example/revision/1)",
    );
    expect(
      createRevisionMarkdown(
        { ...revision, name: "Kvittering [beta]" },
        "https://lumi.example/revision/1",
      ),
    ).toBe(
      "[Kvittering \\[beta\\] – versjon 3](https://lumi.example/revision/1)",
    );
  });
});

describe("survey identity in shared versions", () => {
  const previous = {
    ...shared(document),
    surveyId: "opplevelse",
    definitionHash: "a",
  };

  it("flags a different definition under the same id", () => {
    const changed = {
      ...previous,
      definitionHash: "b",
      document: { ...document, type: "custom" as const },
    };
    const differences = describeRevisionChanges(changed, previous);
    expect(differences).toContain(
      "Rapporten i dashboardet er endret fra Vurdering til Custom.",
    );
    expect(differences).toContainEqual(
      expect.stringContaining("må den bruke en ny survey-ID"),
    );
  });

  it("lists a new id independently of changes to the definition", () => {
    const changed = { ...previous, surveyId: "opplevelse-ny" };
    expect(describeRevisionChanges(changed, previous)).toEqual([
      "Survey-ID er endret fra «opplevelse» til «opplevelse-ny».",
    ]);
  });
});

describe("describeRevisionChanges for the presentation", () => {
  const atContent: SurveyPresentation = { mode: "inline" };

  it("describes a survey that is moved without a single question changing", () => {
    expect(
      describeRevisionChanges(shared(document, atContent), shared(document)),
    ).toEqual([
      "Visningen er endret fra «Flytende panel» til «Ved innholdet».",
    ]);
  });

  it("says that nothing changed when neither the document nor the presentation did", () => {
    expect(
      describeRevisionChanges(
        shared(document, atContent),
        shared(document, atContent),
      ),
    ).toEqual(["Ingen semantiske endringer oppdaget."]);
  });

  it("lists a moved survey together with changes in the document", () => {
    const changed: SurveyDocumentV1 = {
      ...document,
      pages: [{ ...document.pages[0], title: "Hvordan gikk det?" }],
    };

    expect(
      describeRevisionChanges(shared(changed, atContent), shared(document)),
    ).toEqual([
      "Visningen er endret fra «Flytende panel» til «Ved innholdet».",
      "Tittel eller beskrivelse er endret på 1 side(r).",
    ]);
  });

  it("says nothing about the presentation of a version an API from before the choice sent", () => {
    const unknown = {
      ...shared(document),
      presentationUnknown: true,
    };
    const notCompared =
      "Visningen kunne ikke hentes, så den er ikke sammenlignet.";
    expect(
      describeRevisionChanges(shared(document, atContent), unknown),
    ).toEqual([`Ingen endringer i surveydokumentet. ${notCompared}`]);
    const changed: SurveyDocumentV1 = {
      ...document,
      pages: [{ ...document.pages[0], title: "Hvordan gikk det?" }],
    };
    expect(
      describeRevisionChanges(
        { ...shared(changed), presentationUnknown: true },
        shared(document, atContent),
      ),
    ).toEqual([
      "Tittel eller beskrivelse er endret på 1 side(r).",
      notCompared,
    ]);
  });
});

describe("describeRevisionChanges for the order of pages", () => {
  const page = (id: string): SurveyDocumentV1["pages"][number] => ({
    id,
    questions: [
      { id: `sporsmal-${id}`, type: "text", prompt: "Hva tenker du?" },
    ] as SurveyDocumentV1["pages"][number]["questions"],
  });

  it("tells that the pages have changed places, also when an id holds the character between ids", () => {
    const before: SurveyDocumentV1 = {
      ...document,
      pages: [page("a"), page("a|a")],
    };
    const after: SurveyDocumentV1 = {
      ...document,
      pages: [page("a|a"), page("a")],
    };

    expect(describeRevisionChanges(shared(after), shared(before))).toEqual([
      "Rekkefølgen på sidene er endret.",
    ]);
  });
});

describe("serializeSurveyEmbedExample", () => {
  it("uses the floating panel and the lowest version the example runs on", () => {
    const example = serializeSurveyEmbedExample({
      surveyId: "kvittering-v1",
      presentation: FLOATING_PANEL,
    });

    // `transport={{ endpoint }}` came in 2.5.0, after the document format.
    expect(example).toContain('transport={{ endpoint: "/api/lumi/feedback" }}');
    expect(example).toContain(
      "// Krever @navikt/lumi-survey 2.5.0 eller nyere.",
    );
    expect(example).toContain(
      'import { LumiSurveyDock } from "@navikt/lumi-survey/client";',
    );
    expect(example).toContain(
      '    <LumiSurveyDock\n      surveyId="kvittering-v1"',
    );
    expect(example).not.toContain("LumiSurveyInline");
    expect(example).not.toContain("context=");
  });

  it("includes the inline component and its minimum version", () => {
    const example = serializeSurveyEmbedExample({
      surveyId: "kalkulator-v1",
      presentation: {
        mode: "inline",
      },
    });

    // The first version with the buttons the preview shows.
    expect(example).toContain(
      "// Krever @navikt/lumi-survey 2.7.0 eller nyere.",
    );
    expect(example).toContain(
      'import { LumiSurveyInline } from "@navikt/lumi-survey/client";',
    );
    expect(example).not.toContain("context=");
    // The secondary button is the default of the component.
    expect(example).not.toContain("style=");

    expect(example).not.toContain("LumiSurveyDock");
  });

  it("asks for the primary button when it is chosen for a survey at the content", () => {
    const example = serializeSurveyEmbedExample({
      surveyId: "kalkulator-v1",
      presentation: { mode: "inline" },
      buttonVariant: "primary",
    });

    expect(example).toContain(
      [
        '      transport={{ endpoint: "/api/lumi/feedback" }}',
        '      style={{ buttonVariant: "primary" }}',
        "    />",
      ].join("\n"),
    );
  });

  it("leaves the button of the floating panel alone", () => {
    const example = serializeSurveyEmbedExample({
      surveyId: "kvittering-v1",
      presentation: FLOATING_PANEL,
      buttonVariant: "primary",
    });

    expect(example).not.toContain("style=");
  });

  it("writes a survey id with quotes or braces as an expression", () => {
    const example = serializeSurveyEmbedExample({
      surveyId: 'min "survey" {1}',
      presentation: FLOATING_PANEL,
    });

    expect(example).toContain('surveyId={"min \\"survey\\" {1}"}');
  });

  it("writes a survey id with an entity as an expression, so JSX does not decode it", () => {
    // In a quoted JSX attribute `&amp;` is read as `&`, which is another id.
    const example = serializeSurveyEmbedExample({
      surveyId: "valg&amp;svar",
      presentation: FLOATING_PANEL,
    });

    expect(example).toContain('surveyId={"valg&amp;svar"}');
    expect(example).not.toContain('surveyId="valg');
  });

  it("imports both components from the entry that works in a server component", () => {
    // The main entry has no "use client". Rendered from a server component
    // in the Next.js App Router, it fails.
    for (const presentation of [FLOATING_PANEL, { mode: "inline" as const }]) {
      const example = serializeSurveyEmbedExample({
        surveyId: "kalkulator-v1",
        presentation,
      });
      expect(example).toMatch(/from "@navikt\/lumi-survey\/client";\n/);

      expect(example).toContain('import { survey } from "./survey";');
    }
  });
});
