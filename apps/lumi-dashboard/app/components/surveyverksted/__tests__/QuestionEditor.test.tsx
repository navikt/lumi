import {
  createDiscoverySurveyDocument,
  createTaskPrioritySurveyDocument,
  createTopTasksSurveyDocument,
  type SurveyDocumentV1,
  type SurveyQuestionV1,
} from "@navikt/lumi-survey";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ComponentProps, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { surveyTemplates } from "~/routes/surveyverksted.index";
import {
  findHandoffIssues,
  SURVEY_TEMPLATE_PLACEHOLDER_LABELS,
  SURVEY_TEMPLATE_PLACEHOLDER_OPTION_VALUE,
} from "~/utils/surveyDocument";
import { QuestionEditor } from "../QuestionEditor/QuestionEditor";
import type { StageSurfaceProps } from "../StageSurface";

// The respondent widget has its own interaction suite; these tests exercise
// controlled author edits and safeguards, independent of its viewport renderer.
// The stand-in keeps the props it was last given, so tests can read what the
// preview shows and report page changes the way the widget does.
const stage = vi.hoisted(() => ({
  latest: undefined as StageSurfaceProps | undefined,
}));
vi.mock("../StageSurface", () => ({
  StageSurface: (props: StageSurfaceProps) => {
    stage.latest = props;
    return <div>Respondentvisning</div>;
  },
}));
function stageProps() {
  if (!stage.latest) throw new Error("The preview is not shown");
  return stage.latest;
}
function showPreviewStep(index: number) {
  act(() => stageProps().onStepChange?.(index));
}
beforeEach(() => {
  stage.latest = undefined;
});

const choice: SurveyQuestionV1 = {
  id: "choice",
  type: "singleChoice",
  prompt: "Har du gjennomført møtet?",
  required: true,
  options: [
    { value: "yes", label: "Ja" },
    { value: "no", label: "Nei" },
    { value: "unsure", label: "Usikker" },
  ],
};
const followup: SurveyQuestionV1 = {
  id: "followup",
  type: "text",
  prompt: "Hvordan gikk møtet?",
  maxLength: 1000,
  visibleIf: { questionId: "choice", operator: "EQ", value: "yes" },
};
/** The floating panel, as every existing test of the editor assumes. */
const presentationProps = {
  presentation: { mode: "dock" as const },
  onPresentationChange: () => {},
  inlineWidth: "full" as const,
  onInlineWidthChange: () => {},
};
function makeDocument(
  first: SurveyQuestionV1,
  ...questions: SurveyQuestionV1[]
): SurveyDocumentV1 {
  return {
    authoringSchemaVersion: 1,
    type: "custom",
    pages: [
      { id: `page-${first.id}`, questions: [first] },
      ...questions.map((question) => ({
        id: `page-${question.id}`,
        questions: [question] as [SurveyQuestionV1],
      })),
    ],
  };
}

/**
 * The editor as its page holds it: the page owns whether the author builds or
 * tries the survey, and has the button that switches between the two.
 */
function EditorInPage(
  props: Omit<
    ComponentProps<typeof QuestionEditor>,
    "mode" | "onModeChange" | "previewHref"
  >,
) {
  const [mode, setMode] = useState<"build" | "try">("build");
  return (
    <>
      <button
        type="button"
        onClick={() => setMode(mode === "build" ? "try" : "build")}
      >
        {mode === "build" ? "Prøv surveyen" : "Tilbake til redigeringen"}
      </button>
      <QuestionEditor
        {...props}
        mode={mode}
        onModeChange={setMode}
        previewHref={null}
      />
    </>
  );
}

function renderEditor(initial = makeDocument(choice, followup)) {
  const onChange = vi.fn<(document: SurveyDocumentV1) => void>();
  const onAdvanced = vi.fn();
  // biome-ignore lint/correctness/noComponentHookFactories: Created once per test, outside React rendering, to isolate its state.
  function ControlledEditor() {
    const [document, setDocument] = useState(initial);
    return (
      <EditorInPage
        {...presentationProps}
        document={document}
        surveyId="dialogmote"
        onAdvanced={onAdvanced}
        onChange={(next) => {
          onChange(next);
          setDocument(next);
        }}
      />
    );
  }
  render(<ControlledEditor />);
  return { onChange, onAdvanced };
}

function editor() {
  return within(screen.getByRole("region", { name: "Rediger spørsmål" }));
}
async function selectQuestion(number: number, prompt: string) {
  await userEvent.click(
    screen.getAllByRole("button", {
      name: `Spørsmål ${number} · ${prompt}`,
    })[0],
  );
  await waitFor(() =>
    expect(
      screen.getByRole("region", { name: "Rediger spørsmål" }),
    ).toHaveFocus(),
  );
}

describe("QuestionEditor controlled editing", () => {
  it("keeps questions with screen-like IDs separate from welcome and thank-you editing", async () => {
    const first: SurveyQuestionV1 = {
      id: "$intro",
      type: "text",
      prompt: "Første spørsmål",
    };
    const second: SurveyQuestionV1 = {
      id: "$success",
      type: "text",
      prompt: "Andre spørsmål",
    };
    const { onChange } = renderEditor(makeDocument(first, second));
    expect(editor().getByLabelText("Spørsmålstekst")).toHaveValue(first.prompt);
    await userEvent.click(
      screen.getAllByRole("button", { name: "Velkomstside" })[0],
    );
    expect(
      screen.getByRole("region", { name: "Rediger velkomstside" }),
    ).toBeInTheDocument();
    await selectQuestion(2, second.prompt);
    await userEvent.type(editor().getByLabelText("Spørsmålstekst"), "!");
    expect(onChange.mock.calls.at(-1)?.[0].pages[1].questions[0]).toMatchObject(
      { id: "$success", prompt: `${second.prompt}!` },
    );
    await userEvent.click(
      screen.getAllByRole("button", { name: "Takkeside" })[0],
    );
    expect(
      screen.getByRole("region", { name: "Rediger takkeside" }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Angre" }));
    expect(editor().getByLabelText("Spørsmålstekst")).toHaveValue(
      second.prompt,
    );
  });

  it("offers the choice of display with the widget, not with the text of the welcome and thank-you pages", async () => {
    renderEditor();
    const display = () => screen.queryByRole("radiogroup", { name: "Visning" });
    expect(display()).toBeInTheDocument();

    // These two are previewed as text, where the choice would change nothing.
    await userEvent.click(
      screen.getAllByRole("button", { name: "Velkomstside" })[0],
    );
    expect(display()).not.toBeInTheDocument();
    await userEvent.click(
      screen.getAllByRole("button", { name: "Takkeside" })[0],
    );
    expect(display()).not.toBeInTheDocument();

    await selectQuestion(1, choice.prompt);
    expect(display()).toBeInTheDocument();
  });

  it("reports a new document without mutating input and undoes one continuous text edit", async () => {
    const initial = makeDocument(choice, followup);
    const snapshot = structuredClone(initial);
    const { onChange } = renderEditor(initial);
    await userEvent.type(editor().getByLabelText("Spørsmålstekst"), " Nå");
    expect(onChange.mock.calls.at(-1)?.[0].pages[0].questions[0].prompt).toBe(
      `${choice.prompt} Nå`,
    );
    expect(initial).toEqual(snapshot);
    expect(
      onChange.mock.calls.at(-1)?.[0].pages[1].questions[0].visibleIf,
    ).toEqual(followup.visibleIf);

    await userEvent.click(screen.getByRole("button", { name: "Angre" }));
    expect(onChange.mock.calls.at(-1)?.[0]).toEqual(initial);
    expect(editor().getByLabelText("Spørsmålstekst")).toHaveValue(
      choice.prompt,
    );
    expect(screen.getByRole("button", { name: "Angre" })).toBeDisabled();
  });

  it("clears undo when the parent supplies an independent repaired document", async () => {
    const initial = makeDocument(choice, followup);
    const onChange = vi.fn();
    const props = {
      ...presentationProps,
      surveyId: "dialogmote",
      onChange,
      onAdvanced: vi.fn(),
    };
    const { rerender } = render(<EditorInPage {...props} document={initial} />);
    await userEvent.type(editor().getByLabelText("Spørsmålstekst"), "!");
    expect(screen.getByRole("button", { name: "Angre" })).toBeEnabled();
    const repaired = { ...initial, intro: { title: "Ny velkomst" } };
    rerender(<EditorInPage {...props} document={repaired} />);
    expect(screen.getByRole("button", { name: "Angre" })).toBeDisabled();
  });

  it("takes away the notice that offers undo when the parent supplies an independent document", async () => {
    const initial = makeDocument(choice, followup, {
      ...followup,
      id: "extra",
      prompt: "Noe mer?",
      visibleIf: undefined,
    });
    const props = {
      ...presentationProps,
      surveyId: "dialogmote",
      onChange: vi.fn(),
      onAdvanced: vi.fn(),
    };
    const { rerender } = render(<EditorInPage {...props} document={initial} />);
    await selectQuestion(3, "Noe mer?");
    await userEvent.click(screen.getByRole("button", { name: "Handlinger" }));
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Slett spørsmål" }),
    );
    expect(
      screen.getByText("Spørsmålet er slettet. Du kan angre."),
    ).toBeVisible();

    const repaired = { ...initial, intro: { title: "Ny velkomst" } };
    rerender(<EditorInPage {...props} document={repaired} />);

    expect(
      screen.queryByText("Spørsmålet er slettet. Du kan angre."),
    ).toBeNull();
    expect(screen.getByRole("button", { name: "Angre" })).toBeDisabled();
  });

  it("keeps undo when the author changes the display, and undo leaves the display as chosen", async () => {
    const initial = makeDocument(choice, followup);
    const onPresentationChange = vi.fn();
    const onChange = vi.fn();
    render(
      <EditorInPage
        {...presentationProps}
        onPresentationChange={onPresentationChange}
        document={initial}
        surveyId="dialogmote"
        onChange={onChange}
        onAdvanced={vi.fn()}
      />,
    );
    await userEvent.type(editor().getByLabelText("Spørsmålstekst"), "!");

    await userEvent.click(screen.getByRole("radio", { name: "Ved innholdet" }));
    expect(onPresentationChange).toHaveBeenCalledExactlyOnceWith({
      mode: "inline",
    });

    await userEvent.click(screen.getByRole("button", { name: "Angre" }));
    expect(onChange).toHaveBeenLastCalledWith(initial);
    expect(onPresentationChange).toHaveBeenCalledOnce();
  });

  it("can still undo a deleted question after the display is changed", async () => {
    renderEditor(
      makeDocument(choice, followup, {
        ...followup,
        id: "extra",
        prompt: "Noe mer?",
        visibleIf: undefined,
      }),
    );
    const extra = { name: "Spørsmål 3 · Noe mer?" };
    await selectQuestion(3, "Noe mer?");
    await userEvent.click(screen.getByRole("button", { name: "Handlinger" }));
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Slett spørsmål" }),
    );
    expect(screen.queryAllByRole("button", extra)).toHaveLength(0);

    await userEvent.click(screen.getByRole("radio", { name: "Ved innholdet" }));
    expect(
      screen.getByText("Spørsmålet er slettet. Du kan angre."),
    ).toBeVisible();

    await userEvent.click(screen.getByRole("button", { name: "Angre" }));
    expect(screen.getAllByRole("button", extra).length).toBeGreaterThan(0);
  });

  it("adds an answer-based follow-up after the entire source page and can undo it", async () => {
    const initial = makeDocument(choice, followup);
    initial.pages = [
      { id: "group", title: "Møtet", questions: [choice, followup] },
    ];
    const { onChange } = renderEditor(initial);
    await userEvent.click(
      editor().getByRole("button", {
        name: "Legg til oppfølgingsspørsmål for: Ja",
      }),
    );
    const next = onChange.mock.calls.at(-1)?.[0];
    expect(next?.pages).toHaveLength(2);
    expect(next?.pages[0]).toEqual(initial.pages[0]);
    expect(next?.pages[1].questions[0]).toMatchObject({
      prompt: "",
      type: "text",
      visibleIf: { questionId: "choice", operator: "EQ", value: "yes" },
    });
    await userEvent.click(screen.getByRole("button", { name: "Angre" }));
    expect(onChange.mock.calls.at(-1)?.[0]).toEqual(initial);
  });
});

describe("QuestionEditor build preview", () => {
  const rest: SurveyQuestionV1 = {
    id: "rest",
    type: "text",
    prompt: "Er det noe mer du vil si?",
    maxLength: 1000,
  };
  // With restartOnPageChange off, only these remount the respondent.
  function restartKey() {
    const { instanceKey, nonce } = stageProps();
    return { instanceKey, nonce };
  }
  async function afterEditorFocusFrame() {
    await act(
      () => new Promise((resolve) => requestAnimationFrame(() => resolve(0))),
    );
  }

  it("previews every page from the selected one with every question", () => {
    renderEditor(makeDocument(choice, followup, rest));
    expect(
      screen.getByRole("heading", { name: "Forhåndsvis sidene" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Starter på valgt side og viser alle spørsmålene på hver side. Velg «Prøv surveyen» for å se hvem som får hva.",
      ),
    ).toBeInTheDocument();
    const { document, initialPageId, restartOnPageChange } = stageProps();
    expect(document.pages.map((page) => page.id)).toEqual([
      "page-choice",
      "page-followup",
      "page-rest",
    ]);
    expect(document.pages[1].questions[0]).toEqual({
      id: followup.id,
      type: followup.type,
      prompt: followup.prompt,
      maxLength: 1000,
    });
    expect(document.pages[0].questions[0]).toMatchObject({ required: true });
    expect(initialPageId).toBe("page-choice");
    expect(restartOnPageChange).toBe(false);
  });

  it("names a single page without promising more", () => {
    renderEditor(makeDocument(choice));
    expect(
      screen.getByRole("heading", { name: "Forhåndsvis siden" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Viser alle spørsmålene på siden. Velg «Prøv surveyen» for å se hvem som får hva.",
      ),
    ).toBeInTheDocument();
  });

  it("lets the outline follow the respondent without restarting the preview or moving focus", async () => {
    renderEditor(makeDocument(choice, followup, rest));
    const started = restartKey();

    showPreviewStep(1);
    expect(editor().getByLabelText("Spørsmålstekst")).toHaveValue(
      followup.prompt,
    );
    expect(
      screen.getAllByRole("button", {
        name: `Spørsmål 2 · ${followup.prompt}`,
      })[0],
    ).toHaveAttribute("aria-current", "step");
    // A reset (closing the dock) starts on the page the author is on.
    expect(stageProps().initialPageId).toBe("page-followup");
    await afterEditorFocusFrame();
    expect(document.body).toHaveFocus();
    showPreviewStep(2);
    expect(editor().getByLabelText("Spørsmålstekst")).toHaveValue(rest.prompt);
    // «Tilbake» in the preview.
    showPreviewStep(1);
    expect(editor().getByLabelText("Spørsmålstekst")).toHaveValue(
      followup.prompt,
    );
    expect(restartKey()).toEqual(started);
  });

  it("keeps the selected question when the preview shows its page", async () => {
    const second: SurveyQuestionV1 = {
      id: "second",
      type: "text",
      prompt: "Hva gikk bra?",
    };
    const initial = makeDocument(choice, followup);
    initial.pages = [
      { id: "group", questions: [choice, second] },
      { id: "page-followup", questions: [followup] },
    ];
    renderEditor(initial);
    await selectQuestion(2, second.prompt);
    const selected = restartKey();

    showPreviewStep(0);
    expect(editor().getByLabelText("Spørsmålstekst")).toHaveValue(
      second.prompt,
    );
    showPreviewStep(1);
    showPreviewStep(0);
    expect(editor().getByLabelText("Spørsmålstekst")).toHaveValue(
      choice.prompt,
    );
    expect(restartKey()).toEqual(selected);
  });

  it("starts the preview again where the author chooses, edits or asks for it", async () => {
    renderEditor(makeDocument(choice, followup, rest));
    showPreviewStep(2);
    const followed = restartKey();

    // The start page again, while the preview is further on.
    await selectQuestion(1, choice.prompt);
    expect(stageProps().initialPageId).toBe("page-choice");
    expect(restartKey().nonce).not.toBe(followed.nonce);

    // The page the preview already shows keeps it running.
    showPreviewStep(1);
    const running = restartKey();
    await selectQuestion(2, followup.prompt);
    expect(restartKey()).toEqual(running);

    // An edit starts the preview on the edited page, so the editor stays.
    await userEvent.type(editor().getByLabelText("Spørsmålstekst"), "!");
    expect(stageProps().initialPageId).toBe("page-followup");
    expect(restartKey().instanceKey).not.toBe(running.instanceKey);
    showPreviewStep(1);
    expect(editor().getByLabelText("Spørsmålstekst")).toHaveValue(
      `${followup.prompt}!`,
    );

    // «Start på nytt» starts again on the page the preview shows.
    const edited = restartKey();
    await userEvent.click(
      screen.getByRole("button", { name: "Start på nytt" }),
    );
    expect(stageProps().initialPageId).toBe("page-followup");
    expect(restartKey().nonce).not.toBe(edited.nonce);
  });

  it("starts on the selected page after the thank-you screen and the full run, which keeps conditions", async () => {
    renderEditor(makeDocument(choice, followup, rest));
    showPreviewStep(1);
    await userEvent.click(
      screen.getAllByRole("button", { name: "Takkeside" })[0],
    );
    expect(
      screen.queryByRole("button", { name: "Start på nytt" }),
    ).not.toBeInTheDocument();
    await selectQuestion(2, followup.prompt);
    expect(stageProps().initialPageId).toBe("page-followup");

    await userEvent.click(
      screen.getByRole("button", { name: "Prøv surveyen" }),
    );
    expect(stageProps().document.pages[1].questions[0].visibleIf).toEqual(
      followup.visibleIf,
    );
    expect(stageProps().initialPageId).toBeUndefined();
    expect(stageProps().restartOnPageChange).toBe(true);
    expect(stageProps().onStepChange).toBeUndefined();

    await userEvent.click(
      screen.getByRole("button", { name: "Tilbake til redigeringen" }),
    );
    expect(stageProps().initialPageId).toBe("page-followup");
    expect(stageProps().onStepChange).toBeDefined();
  });
});

describe("QuestionEditor condition and analysis safeguards", () => {
  it("distinguishes the current group from joining the previous page", async () => {
    const second: SurveyQuestionV1 = {
      id: "second",
      type: "text",
      prompt: "Andre erfaringer",
    };
    const fourth: SurveyQuestionV1 = {
      id: "fourth",
      type: "text",
      prompt: "Fortell mer",
    };
    const initial = makeDocument(choice, second, followup, fourth);
    initial.pages = [
      initial.pages[0],
      initial.pages[1],
      { id: "group", title: "Detaljer", questions: [followup, fourth] },
    ];
    const { onChange } = renderEditor(initial);
    await selectQuestion(3, followup.prompt);
    expect(
      editor().getByRole("radio", {
        name: "Sammen med de andre spørsmålene på siden",
      }),
    ).toBeChecked();
    const previous = editor().getByRole("radio", {
      name: "Sammen med spørsmål 2",
    });
    expect(previous).not.toBeChecked();
    await userEvent.click(previous);
    const next = onChange.mock.calls.at(-1)?.[0];
    expect(
      next?.pages.map((page) => page.questions.map((question) => question.id)),
    ).toEqual([["choice"], ["second", "followup"], ["fourth"]]);
    expect(next?.pages[2]).toEqual({
      id: "group",
      title: "Detaljer",
      questions: [fourth],
    });
  });

  it("creates and edits a rating range follow-up without silently simplifying its rule", async () => {
    const rating: SurveyQuestionV1 = {
      id: "rating",
      type: "rating",
      prompt: "Hvor sannsynlig er det at du anbefaler oss?",
      variant: "nps",
    };
    const { onChange } = renderEditor(makeDocument(rating));
    await userEvent.click(
      editor().getByRole("button", { name: "Ved middels svar (7–8)" }),
    );
    const condition = {
      all: [
        { questionId: "rating", operator: "GT", value: 6 },
        { questionId: "rating", operator: "LT", value: 9 },
      ],
    };
    expect(
      onChange.mock.calls.at(-1)?.[0].pages[1].questions[0].visibleIf,
    ).toEqual(condition);
    await userEvent.click(editor().getByRole("button", { name: "Endre hvem" }));
    expect(
      editor().getByText(/Dette spørsmålet har en tilpasset regel/),
    ).toBeVisible();
    await userEvent.type(
      editor().getByLabelText("Spørsmålstekst"),
      "Hva kan bli bedre?",
    );
    expect(
      onChange.mock.calls.at(-1)?.[0].pages[1].questions[0].visibleIf,
    ).toEqual(condition);
  });

  it("shows the consequence of skipping an optional source before the rule editor is opened", async () => {
    const optional = { ...choice, required: false };
    const answered = {
      ...followup,
      visibleIf: { questionId: "choice", operator: "EXISTS" as const },
    };
    renderEditor(makeDocument(optional, answered));
    await selectQuestion(2, answered.prompt);
    expect(editor().getByText(/Spørsmål 1 er valgfritt/)).toHaveTextContent(
      /Hopper brukeren over det, vises ikke dette spørsmålet/,
    );
    expect(editor().getByRole("button", { name: "Endre hvem" })).toBeVisible();
  });

  it("commits an edited template task to a real stable value so it can be shared", async () => {
    const initial = createTopTasksSurveyDocument({
      tasks: [
        {
          value: SURVEY_TEMPLATE_PLACEHOLDER_OPTION_VALUE,
          label: SURVEY_TEMPLATE_PLACEHOLDER_LABELS[0],
        },
      ],
    });
    const { onChange } = renderEditor(initial);
    const option = editor().getByLabelText("Alternativ 1");
    await userEvent.clear(option);
    await userEvent.type(option, "Sende søknad");
    await userEvent.tab();
    const next = onChange.mock.calls.at(-1)?.[0];
    if (!next) throw new Error("Expected an edited task document");
    const task = next.pages
      .flatMap((page) => page.questions)
      .find((question) => question.id === "task");
    if (!task || !("options" in task))
      throw new Error("Expected a task choice field");
    expect(task.options[0]).toEqual({
      value: "sende-soknad",
      label: "Sende søknad",
    });
    expect(
      findHandoffIssues(next).filter((issue) => issue.questionId === "task"),
    ).toEqual([]);
  });

  it("lets authors configure a task-priority list while retaining its minimum two tasks", async () => {
    const initial = createTaskPrioritySurveyDocument({
      tasks: [
        { value: "apply", label: "Søke" },
        { value: "status", label: "Se status" },
      ],
    });
    const { onChange } = renderEditor(initial);
    expect(
      editor().getByRole("heading", { name: "Fast spørsmål i Task Priority" }),
    ).toBeVisible();
    expect(
      editor().getByText(/bruker svarene til å rangere oppgavene/),
    ).toBeVisible();
    const priority = initial.pages
      .flatMap((page) => page.questions)
      .find((question) => question.id === "priority");
    if (!priority) throw new Error("Expected the priority question");
    await userEvent.click(
      editor().getByRole("button", { name: "Handlinger for alternativ 1" }),
    );
    expect(
      screen.getByRole("menuitem", { name: "Slett alternativ" }),
    ).toHaveAttribute("aria-disabled", "true");
    await userEvent.keyboard("{Escape}");
    await userEvent.click(
      editor().getByRole("button", { name: "Legg til svaralternativ" }),
    );
    const edited = onChange.mock.calls
      .at(-1)?.[0]
      .pages.flatMap((page) => page.questions)
      .find((question) => question.id === "priority");
    if (!edited || !("options" in edited))
      throw new Error("Expected edited priority options");
    expect(edited.options).toHaveLength(3);
    expect(edited.required).toBe(true);
    expect(edited.visibleIf).toBeUndefined();
  });

  it("preserves an advanced multi-source condition while opening its editor and editing the wording", async () => {
    const second: SurveyQuestionV1 = {
      id: "second",
      type: "text",
      prompt: "Andre erfaringer",
    };
    const advanced: SurveyQuestionV1 = {
      ...followup,
      visibleIf: {
        any: [
          { questionId: "choice", operator: "EQ", value: "yes" },
          { questionId: "second", operator: "EXISTS" },
        ],
      },
    };
    const { onChange } = renderEditor(makeDocument(choice, second, advanced));
    await selectQuestion(3, advanced.prompt);
    await userEvent.click(editor().getByRole("button", { name: "Endre hvem" }));
    expect(
      editor().getByText(/Dette spørsmålet har en tilpasset regel/),
    ).toBeVisible();
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.type(editor().getByLabelText("Spørsmålstekst"), "!");
    expect(
      onChange.mock.calls.at(-1)?.[0].pages[2].questions[0].visibleIf,
    ).toEqual(advanced.visibleIf);
  });

  it("blocks changing a source's answer type while value-based follow-ups depend on it", async () => {
    const { onChange } = renderEditor();
    await userEvent.selectOptions(
      editor().getByLabelText("Hvordan skal brukeren svare?"),
      "multiChoice",
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      /Spørsmål 2 følger opp svaralternativer eller verdier her/,
    );
    expect(editor().getByLabelText("Hvordan skal brukeren svare?")).toHaveValue(
      "singleChoice",
    );
    expect(onChange).not.toHaveBeenCalled();
  });

  it("allows type changes when dependents only require an answer and preserves their rules", async () => {
    const answered = {
      ...followup,
      visibleIf: { questionId: "choice", operator: "EXISTS" as const },
    };
    const { onChange } = renderEditor(makeDocument(choice, answered));
    await userEvent.selectOptions(
      editor().getByLabelText("Hvordan skal brukeren svare?"),
      "text",
    );
    expect(onChange.mock.calls.at(-1)?.[0].pages[0].questions[0].type).toBe(
      "text",
    );
    expect(
      onChange.mock.calls.at(-1)?.[0].pages[1].questions[0].visibleIf,
    ).toEqual(answered.visibleIf);
  });

  it("allows type changes when a follow-up's value rule points to another question", async () => {
    const role: SurveyQuestionV1 = {
      id: "role",
      type: "singleChoice",
      prompt: "Hvilken rolle har du?",
      options: [
        { value: "leader", label: "Leder" },
        { value: "employee", label: "Ansatt" },
      ],
    };
    const mixed: SurveyQuestionV1 = {
      ...followup,
      visibleIf: {
        all: [
          { questionId: "role", operator: "EQ", value: "leader" },
          { questionId: "choice", operator: "EXISTS" },
        ],
      },
    };
    const { onChange } = renderEditor(makeDocument(role, choice, mixed));
    await selectQuestion(2, choice.prompt);
    await userEvent.selectOptions(
      editor().getByLabelText("Hvordan skal brukeren svare?"),
      "text",
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    const next = onChange.mock.calls.at(-1)?.[0];
    expect(next?.pages[1].questions[0].type).toBe("text");
    expect(next?.pages[2].questions[0].visibleIf).toEqual(mixed.visibleIf);
  });

  it("allows changing the scale in the «Hvordan opplevde brukeren tjenesten?» template", async () => {
    const template = surveyTemplates.rating();
    const commentRule = template.pages[0].questions[1].visibleIf;
    const { onChange } = renderEditor(template);
    const scale = editor().getByLabelText("Vurderingsskala");
    expect(scale).toHaveAccessibleDescription(
      "Bytter du skala etter at surveyen er tatt i bruk, må appen bruke en ny survey-ID.",
    );
    await userEvent.selectOptions(scale, "thumbs");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(editor().getByLabelText("Vurderingsskala")).toHaveValue("thumbs");
    const next = onChange.mock.calls.at(-1)?.[0];
    expect(next?.type).toBe("rating");
    expect(next?.pages[0].questions[0]).toMatchObject({
      id: "rating",
      variant: "thumbs",
    });
    expect(next?.pages[0].questions[1]).toMatchObject({
      id: "kommentar",
      visibleIf: commentRule,
    });
  });

  it("blocks changing the scale while a follow-up depends on the rating value", async () => {
    const template = surveyTemplates.rating();
    template.pages[0].questions[1].visibleIf = {
      any: [
        { questionId: "rating", operator: "EXISTS" },
        { questionId: "rating", operator: "LT", value: 3 },
      ],
    };
    const { onChange } = renderEditor(template);
    await userEvent.selectOptions(
      editor().getByLabelText("Vurderingsskala"),
      "nps",
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Spørsmål 2 følger opp verdier i denne vurderingen. Endre hvem de skal vises til før du bytter skala.",
    );
    expect(editor().getByLabelText("Vurderingsskala")).toHaveValue("emoji");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("blocks removing an option referenced by a follow-up", async () => {
    const { onChange } = renderEditor();
    await userEvent.click(
      editor().getByRole("button", { name: "Handlinger for alternativ 1" }),
    );
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Slett alternativ" }),
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      /Spørsmål 2 bruker dette svaret/,
    );
    expect(onChange).not.toHaveBeenCalled();
    expect(editor().getByLabelText("Alternativ 1")).toHaveValue("Ja");
  });

  it("removes an unused option without changing stable values or the remaining follow-up", async () => {
    const { onChange } = renderEditor();
    await userEvent.click(
      editor().getByRole("button", { name: "Handlinger for alternativ 3" }),
    );
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Slett alternativ" }),
    );
    const next = onChange.mock.calls.at(-1)?.[0];
    expect(next?.pages[0].questions[0]).toMatchObject({
      options: [
        { value: "yes", label: "Ja" },
        { value: "no", label: "Nei" },
      ],
    });
    expect(next?.pages[1].questions[0].visibleIf).toEqual(followup.visibleIf);
  });

  it("explains which fixed follow-up would be lost when deleting its source in an older draft", async () => {
    const initial = createDiscoverySurveyDocument();
    const task = initial.pages[0].questions[0];
    task.visibleIf = { questionId: choice.id, operator: "EXISTS" };
    initial.pages.unshift({ id: "source", questions: [choice] });
    const { onChange } = renderEditor(initial);
    await userEvent.click(editor().getByRole("button", { name: "Handlinger" }));
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Slett spørsmål" }),
    );
    const dialog = within(screen.getByRole("dialog"));
    expect(
      dialog.getByText(
        /Spørsmål 2 er et fast spørsmål i Discovery og kan ikke slettes/,
      ),
    ).toBeVisible();
    expect(
      dialog.queryByRole("button", { name: /Slett spørsmålet og/ }),
    ).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("names the rule that still depends on a retained source and leaves all questions intact", async () => {
    const other: SurveyQuestionV1 = {
      id: "other",
      type: "text",
      prompt: "Hva kom du for å gjøre?",
    };
    const mixed = {
      ...followup,
      id: "mixed",
      prompt: "Hva manglet?",
      visibleIf: {
        any: [
          { questionId: choice.id, operator: "EXISTS" as const },
          { questionId: other.id, operator: "EXISTS" as const },
        ],
      },
    };
    const { onChange } = renderEditor(
      makeDocument(choice, followup, other, mixed),
    );
    await userEvent.click(editor().getByRole("button", { name: "Handlinger" }));
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Slett spørsmål" }),
    );
    const dialog = within(screen.getByRole("dialog"));
    const warning = dialog.getByText(/følger opp spørsmålet du vil slette/);
    expect(warning).toHaveTextContent("Spørsmål 4 · Hva manglet?");
    expect(warning).toHaveTextContent("Hva kom du for å gjøre?");
    expect(warning).not.toHaveTextContent(followup.prompt);
    expect(
      dialog.queryByRole("button", { name: /Slett spørsmålet og/ }),
    ).toBeNull();
    await userEvent.click(dialog.getByRole("button", { name: "Avbryt" }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("can cancel and undo deleting the Discovery success question with its follow-up in Custom", async () => {
    const initial = {
      ...createDiscoverySurveyDocument(),
      type: "custom" as const,
    };
    const { onChange } = renderEditor(initial);
    await selectQuestion(2, "Fikk du gjort det?");
    const requestDelete = async () => {
      await userEvent.click(
        editor().getByRole("button", { name: "Handlinger" }),
      );
      await userEvent.click(
        screen.getByRole("menuitem", { name: "Slett spørsmål" }),
      );
      return within(screen.getByRole("dialog"));
    };
    const first = await requestDelete();
    expect(first.getByRole("listitem")).toHaveTextContent("Hva hindret deg?");
    await userEvent.click(first.getByRole("button", { name: "Avbryt" }));
    expect(onChange).not.toHaveBeenCalled();
    const second = await requestDelete();
    await userEvent.click(
      second.getByRole("button", {
        name: "Slett spørsmålet og 1 oppfølgingsspørsmål",
      }),
    );
    expect(onChange.mock.lastCall?.[0].pages).toEqual([initial.pages[0]]);
    await userEvent.click(screen.getByRole("button", { name: "Angre" }));
    expect(onChange.mock.lastCall?.[0]).toEqual(initial);
  });

  it("still offers reordering for a fixed question grouped with a deletable one", async () => {
    const initial = createDiscoverySurveyDocument();
    initial.pages[0].questions.push(choice);
    renderEditor(initial);
    await userEvent.click(editor().getByRole("button", { name: "Handlinger" }));
    expect(
      screen.getByRole("menuitem", { name: "Flytt spørsmål ned" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("menuitem", { name: "Slett spørsmål" }),
    ).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await selectQuestion(2, choice.prompt);
    await userEvent.click(editor().getByRole("button", { name: "Handlinger" }));
    expect(
      screen.getByRole("menuitem", { name: "Slett spørsmål" }),
    ).toBeVisible();
  });

  it("keeps required analysis fields unconditional while allowing their wording to change", async () => {
    const initial = createDiscoverySurveyDocument();
    const questions = initial.pages.flatMap((page) => page.questions);
    const success = questions.find((question) => question.id === "success");
    if (!success) throw new Error("Discovery fixture needs a success field");
    const { onChange } = renderEditor(initial);
    await selectQuestion(questions.indexOf(success) + 1, success.prompt);
    expect(
      editor().getByRole("heading", { name: "Fast spørsmål i Discovery" }),
    ).toBeVisible();
    expect(
      editor().getByText(/vise hvor mange som fikk gjort det de kom for/),
    ).toBeVisible();
    expect(
      editor().queryByRole("button", { name: "Handlinger" }),
    ).not.toBeInTheDocument();
    const required = editor().getByRole("checkbox", { name: /Må besvares/ });
    expect(required).toBeChecked();
    await userEvent.click(required);
    expect(onChange).not.toHaveBeenCalled();
    expect(
      editor().queryByLabelText("Hvordan skal brukeren svare?"),
    ).not.toBeInTheDocument();
    expect(
      editor().queryByRole("button", { name: "Endre hvem" }),
    ).not.toBeInTheDocument();
    expect(
      editor().queryByRole("button", { name: "Handlinger for alternativ 1" }),
    ).not.toBeInTheDocument();
    await userEvent.type(editor().getByLabelText("Spørsmålstekst"), "!");
    const edited = onChange.mock.calls
      .at(-1)?.[0]
      .pages.flatMap((page) => page.questions)
      .find((question) => question.id === "success");
    expect(edited).toMatchObject({ ...success, prompt: `${success.prompt}!` });
    expect(edited?.visibleIf).toBeUndefined();
  });
});
