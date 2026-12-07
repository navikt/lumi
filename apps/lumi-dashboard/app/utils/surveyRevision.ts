import type {
  SurveyDocumentV1,
  SurveyPageV1,
  SurveyQuestionV1,
} from "@navikt/lumi-survey";
import type {
  InlineButtonVariant,
  SurveyAuthoringRevision,
  SurveyDisplayMode,
  SurveyPresentation,
} from "~/types/surveyAuthoring";
import {
  MIN_WIDGET_VERSION_FOR_ENDPOINT_TRANSPORT,
  MIN_WIDGET_VERSION_FOR_INLINE,
} from "~/utils/surveyDocument";

import { surveyReportName } from "~/utils/surveyReport";

function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJson);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
        .map(([key, child]) => [key, sortJson(child)]),
    );
  }
  return value;
}

export function serializeSurveyDocumentJson(
  document: SurveyDocumentV1,
): string {
  return `${JSON.stringify(sortJson(document), null, 2)}\n`;
}

export function serializeSurveyDocumentTypeScript(
  document: SurveyDocumentV1,
): string {
  return [
    'import type { SurveyDocumentV1 } from "@navikt/lumi-survey";',
    "",
    `export const survey = ${JSON.stringify(sortJson(document), null, 2)} satisfies SurveyDocumentV1;`,
    "",
  ].join("\n");
}

/**
 * The widget component for a display mode, and the lowest widget version the
 * embed example runs on.
 */
export const DISPLAY_MODE_COMPONENTS: Record<
  SurveyDisplayMode,
  { component: string; minWidgetVersion: string }
> = {
  dock: {
    component: "LumiSurveyDock",
    // The document format is older, but the example sends the answers with
    // `transport={{ endpoint }}`.
    minWidgetVersion: MIN_WIDGET_VERSION_FOR_ENDPOINT_TRANSPORT,
  },
  inline: {
    component: "LumiSurveyInline",
    minWidgetVersion: MIN_WIDGET_VERSION_FOR_INLINE,
  },
};

/**
 * A JSX attribute value. A quoted attribute decodes entities such as `&amp;`
 * and cannot hold a quote or a line break, so only plain text is quoted.
 * Everything else is written as an expression.
 */
function jsxString(value: string): string {
  return /^[\p{L}\p{N} ._:/-]*$/u.test(value)
    ? `"${value}"`
    : `{${JSON.stringify(value)}}`;
}

/**
 * The component the developer puts in the app, for the display mode the
 * author chose. It is an example to start from: the document is imported from
 * the exported file, and the developer still decides where the survey stands
 * and where the answers are sent. A survey at the content has a secondary
 * button unless the example asks for the primary one.
 */
export function serializeSurveyEmbedExample({
  surveyId,
  presentation,
  buttonVariant = "secondary",
}: {
  surveyId: string;
  presentation: SurveyPresentation;
  buttonVariant?: InlineButtonVariant;
}): string {
  const { component, minWidgetVersion } =
    DISPLAY_MODE_COMPONENTS[presentation.mode];
  const style =
    presentation.mode === "inline" && buttonVariant === "primary"
      ? ['      style={{ buttonVariant: "primary" }}']
      : [];

  // The client entry also works in a server component in the Next.js App
  // Router. TypeScript finds its types with "bundler" and "node16", not with
  // the older "node" resolution.
  return [
    `// Krever @navikt/lumi-survey ${minWidgetVersion} eller nyere.`,
    `import { ${component} } from "@navikt/lumi-survey/client";`,
    'import { survey } from "./survey";',
    "",
    "export function Tilbakemelding() {",
    "  return (",
    `    <${component}`,
    `      surveyId=${jsxString(surveyId)}`,
    "      survey={survey}",
    '      transport={{ endpoint: "/api/lumi/feedback" }}',
    ...style,
    "    />",
    "  );",
    "}",
    "",
  ].join("\n");
}

export function createRevisionMarkdown(
  revision: SurveyAuthoringRevision,
  revisionUrl: string,
): string {
  const label = `${revision.name} – versjon ${revision.revisionNumber}`.replace(
    /([\\[\]])/g,
    "\\$1",
  );
  return `[${label}](${revisionUrl})`;
}

interface LocatedQuestion {
  pageId: string;
  questionIndex: number;
  question: SurveyQuestionV1;
}

function indexQuestions(document: SurveyDocumentV1) {
  return new Map<string, LocatedQuestion>(
    document.pages.flatMap((page) =>
      page.questions.map((question, questionIndex) => [
        question.id,
        { pageId: page.id, questionIndex, question },
      ]),
    ),
  );
}

function withoutText(question: SurveyQuestionV1) {
  const { prompt: _prompt, description: _description, ...structure } = question;
  return structure;
}

function pageText(page: SurveyPageV1) {
  return { title: page.title, description: page.description };
}

function describeScreenChange(
  changes: string[],
  current: { title: string; body?: string; startLabel?: string } | undefined,
  previous: { title: string; body?: string; startLabel?: string } | undefined,
  noun: string,
  definiteNoun: string,
): void {
  if (current && !previous) {
    changes.push(`${noun} er lagt til.`);
  } else if (!current && previous) {
    changes.push(`${noun} er fjernet.`);
  } else if (
    current &&
    previous &&
    JSON.stringify(current) !== JSON.stringify(previous)
  ) {
    changes.push(`${definiteNoun} er endret.`);
  }
}

const DISPLAY_MODE_NAMES: Record<SurveyDisplayMode, string> = {
  dock: "Flytende panel",
  inline: "Ved innholdet",
};

/**
 * The presentation is stored beside the document, so a version can move the
 * survey without changing a single question.
 */
function describePresentationChange(
  changes: string[],
  current: SurveyPresentation,
  previous: SurveyPresentation,
) {
  if (current.mode !== previous.mode) {
    changes.push(
      `Visningen er endret fra «${DISPLAY_MODE_NAMES[previous.mode]}» til «${DISPLAY_MODE_NAMES[current.mode]}».`,
    );
  }
}

/** What a shared version holds that the next one can differ in. */
export type RevisionContent = Pick<
  SurveyAuthoringRevision,
  "document" | "presentation" | "presentationUnknown"
> &
  Partial<Pick<SurveyAuthoringRevision, "surveyId" | "definitionHash">>;

export function describeRevisionChanges(
  currentRevision: RevisionContent,
  previousRevision?: RevisionContent | null,
): string[] {
  if (!previousRevision) return ["Første delte versjon i prosjektet."];
  const current = currentRevision.document;
  const previous = previousRevision.document;

  const changes: string[] = [];
  if (
    previousRevision.surveyId &&
    currentRevision.surveyId &&
    previousRevision.surveyId !== currentRevision.surveyId
  ) {
    changes.push(
      `Survey-ID er endret fra «${previousRevision.surveyId}» til «${currentRevision.surveyId}».`,
    );
  }
  if (
    previousRevision.definitionHash &&
    currentRevision.definitionHash &&
    previousRevision.definitionHash !== currentRevision.definitionHash &&
    currentRevision.surveyId === previousRevision.surveyId
  ) {
    changes.push(
      "Oppsettet for innsamling er endret. Hvis appen har fått svar med forrige versjon, må den bruke en ny survey-ID for denne versjonen.",
    );
  }
  // An API from before the display choice existed does not say which one a
  // version has, so the display cannot be compared.
  const presentationCompared =
    !currentRevision.presentationUnknown &&
    !previousRevision.presentationUnknown;
  if (presentationCompared) {
    describePresentationChange(
      changes,
      currentRevision.presentation,
      previousRevision.presentation,
    );
  }
  describeScreenChange(
    changes,
    current.intro,
    previous.intro,
    "Velkomstside",
    "Velkomstsiden",
  );
  describeScreenChange(
    changes,
    current.success,
    previous.success,
    "Bekreftelse etter innsending",
    "Bekreftelsen etter innsending",
  );
  if ((current.type ?? "custom") !== (previous.type ?? "custom")) {
    changes.push(
      `Rapporten i dashboardet er endret fra ${surveyReportName(previous.type)} til ${surveyReportName(current.type)}.`,
    );
  }

  const currentPages = new Map(current.pages.map((page) => [page.id, page]));
  const previousPages = new Map(previous.pages.map((page) => [page.id, page]));
  const addedPages = current.pages.filter(
    (page) => !previousPages.has(page.id),
  );
  const removedPages = previous.pages.filter(
    (page) => !currentPages.has(page.id),
  );
  if (addedPages.length > 0)
    changes.push(`${addedPages.length} side(r) er lagt til.`);
  if (removedPages.length > 0)
    changes.push(`${removedPages.length} side(r) er fjernet.`);

  // Compared one by one: an id can hold any character, also one that would
  // join two ids into the same text.
  const currentOrder = current.pages.map((page) => page.id);
  const previousOrder = previous.pages.map((page) => page.id);
  if (
    (currentOrder.length !== previousOrder.length ||
      currentOrder.some((id, index) => id !== previousOrder[index])) &&
    addedPages.length === 0 &&
    removedPages.length === 0
  ) {
    changes.push("Rekkefølgen på sidene er endret.");
  }

  const changedPageText = current.pages.filter((page) => {
    const previousPage = previousPages.get(page.id);
    return (
      previousPage &&
      JSON.stringify(pageText(page)) !== JSON.stringify(pageText(previousPage))
    );
  });
  if (changedPageText.length > 0) {
    changes.push(
      `Tittel eller beskrivelse er endret på ${changedPageText.length} side(r).`,
    );
  }

  const currentQuestions = indexQuestions(current);
  const previousQuestions = indexQuestions(previous);
  const addedQuestions = [...currentQuestions.keys()].filter(
    (id) => !previousQuestions.has(id),
  );
  const removedQuestions = [...previousQuestions.keys()].filter(
    (id) => !currentQuestions.has(id),
  );
  if (addedQuestions.length > 0)
    changes.push(`${addedQuestions.length} spørsmål er lagt til.`);
  if (removedQuestions.length > 0)
    changes.push(`${removedQuestions.length} spørsmål er fjernet.`);

  let movedQuestions = 0;
  let changedQuestionText = 0;
  let changedQuestionStructure = 0;
  for (const [id, located] of currentQuestions) {
    const before = previousQuestions.get(id);
    if (!before) continue;
    if (
      before.pageId !== located.pageId ||
      before.questionIndex !== located.questionIndex
    ) {
      movedQuestions += 1;
    }
    if (
      before.question.prompt !== located.question.prompt ||
      before.question.description !== located.question.description
    ) {
      changedQuestionText += 1;
    }
    if (
      JSON.stringify(withoutText(before.question)) !==
      JSON.stringify(withoutText(located.question))
    ) {
      changedQuestionStructure += 1;
    }
  }
  if (movedQuestions > 0)
    changes.push(`${movedQuestions} spørsmål er flyttet.`);
  if (changedQuestionText > 0)
    changes.push(`Teksten er endret i ${changedQuestionText} spørsmål.`);
  if (changedQuestionStructure > 0)
    changes.push(
      `Innstillinger er endret i ${changedQuestionStructure} spørsmål.`,
    );

  if (!presentationCompared) {
    return changes.length > 0
      ? [...changes, PRESENTATION_NOT_COMPARED]
      : [`Ingen endringer i surveydokumentet. ${PRESENTATION_NOT_COMPARED}`];
  }
  return changes.length > 0
    ? changes
    : ["Ingen semantiske endringer oppdaget."];
}

const PRESENTATION_NOT_COMPARED =
  "Visningen kunne ikke hentes, så den er ikke sammenlignet.";

export function analyticalStructure(document: SurveyDocumentV1): string {
  return JSON.stringify({
    type: document.type ?? "custom",
    fields: document.pages
      .flatMap((page) =>
        page.questions.map((question) => ({
          id: question.id,
          type: question.type,
          variant:
            question.type === "rating"
              ? (question.variant ?? "emoji")
              : undefined,
          options:
            "options" in question
              ? question.options.map((option) => option.value)
              : undefined,
          maxSelections:
            question.type === "multiChoice"
              ? question.maxSelections
              : undefined,
        })),
      )
      .sort((left, right) =>
        left.id < right.id ? -1 : left.id > right.id ? 1 : 0,
      ),
  });
}
