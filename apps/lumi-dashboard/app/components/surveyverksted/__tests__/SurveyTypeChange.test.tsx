import {
  createDiscoverySurveyDocument,
  type SurveyDocumentV1,
} from "@navikt/lumi-survey";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  FixedQuestionNotice,
  SurveyTypeButton,
  SurveyTypeChangeProvider,
  SurveyTypeIssues,
} from "../SurveyTypeChange";

const TASK = "«Hva kom du hit for å gjøre i dag?»";
const SUCCESS = "«Fikk du gjort det?»";

/** The parts as the editor places them, around a draft that takes the change. */
function renderDraft(initial: SurveyDocumentV1, noticeFor?: string) {
  const onChange = vi.fn<(document: SurveyDocumentV1) => void>();
  const onRepair = vi.fn<(document: SurveyDocumentV1) => void>();
  // biome-ignore lint/correctness/noComponentHookFactories: Created once per test, outside React rendering, to isolate its state.
  function Draft() {
    const [survey, setSurvey] = useState(initial);
    return (
      <SurveyTypeChangeProvider
        survey={survey}
        onChange={(next) => {
          onChange(next);
          setSurvey(next);
        }}
        onRepair={onRepair}
      >
        <SurveyTypeButton />
        <SurveyTypeIssues />
        {noticeFor && (
          <FixedQuestionNotice
            surveyType={survey.type}
            questionId={noticeFor}
          />
        )}
      </SurveyTypeChangeProvider>
    );
  }
  render(<Draft />);
  return { onChange, onRepair };
}

function questionsIn(container: HTMLElement) {
  return within(container)
    .getAllByRole("listitem")
    .map((item) => item.textContent);
}

describe("the survey type of a draft", () => {
  it("names the type and explains it with its fixed questions", async () => {
    renderDraft(createDiscoverySurveyDocument());
    await userEvent.click(
      screen.getByRole("button", { name: "Surveytype: Discovery" }),
    );

    const explanation = screen.getByRole("dialog", {
      name: "Surveytype: Discovery",
    });
    expect(
      within(explanation).getByRole("heading", { name: "Discovery" }),
    ).toBeVisible();
    expect(
      within(explanation).getByText(/Brukeren skriver oppgaven med egne ord/),
    ).toBeVisible();
    expect(within(explanation).getByText("Faste spørsmål")).toBeVisible();
    expect(questionsIn(explanation)).toEqual([TASK, SUCCESS]);
    expect(
      within(explanation).getByRole("button", {
        name: "Bytt til Custom",
      }),
    ).toBeVisible();
  });

  it("asks before a fixed question is unlocked, and says what the dashboard no longer shows", async () => {
    const initial = createDiscoverySurveyDocument();
    const { onChange } = renderDraft(initial, "success");
    const unlock = () =>
      userEvent.click(screen.getByRole("button", { name: "Bytt til Custom" }));

    await unlock();
    const dialog = screen.getByRole("dialog", {
      name: "Bytt til Custom?",
    });
    expect(questionsIn(dialog)).toEqual([TASK, SUCCESS]);
    expect(
      within(dialog).getByText(/uten oversikten over oppgavene som går igjen/),
    ).toBeVisible();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Avbryt" }),
    );
    expect(onChange).not.toHaveBeenCalled();
    expect(
      screen.getByRole("heading", { name: "Fast spørsmål i Discovery" }),
    ).toBeVisible();

    await unlock();
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Bytt til Custom",
      }),
    );
    expect(onChange).toHaveBeenCalledExactlyOnceWith({
      ...initial,
      type: "custom",
    });
    expect(
      screen.queryByRole("heading", { name: "Fast spørsmål i Discovery" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Surveytype: Custom" }),
    ).toBeVisible();
  });

  it("offers the way back while the questions still fit, and names the questions that become fixed", async () => {
    const initial: SurveyDocumentV1 = {
      ...createDiscoverySurveyDocument(),
      type: "custom",
    };
    const { onChange } = renderDraft(initial);
    await userEvent.click(
      screen.getByRole("button", { name: "Surveytype: Custom" }),
    );
    expect(
      screen.getByText(
        "Custom har ingen faste spørsmål. Spørsmålene passer fortsatt til Discovery.",
      ),
    ).toBeVisible();

    await userEvent.click(
      screen.getByRole("button", { name: "Bytt til Discovery" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Bytt til Discovery?" });
    expect(
      within(dialog).getByText("Disse spørsmålene blir faste:"),
    ).toBeVisible();
    expect(questionsIn(dialog)).toEqual([TASK, SUCCESS]);
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Bytt til Discovery" }),
    );
    expect(onChange).toHaveBeenCalledExactlyOnceWith({
      ...initial,
      type: "discovery",
    });
  });

  it("offers no change where the questions fit no other type", async () => {
    renderDraft({
      authoringSchemaVersion: 1,
      type: "custom",
      pages: [
        {
          id: "side",
          questions: [{ id: "fritekst", type: "text", prompt: "Noe mer?" }],
        },
      ],
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Surveytype: Custom" }),
    );
    expect(screen.getByText("Custom har ingen faste spørsmål.")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /^Bytt til/ }),
    ).not.toBeInTheDocument();
  });

  it("warns when a fixed question no longer fits the type, and restores it", async () => {
    const broken = createDiscoverySurveyDocument();
    const success = broken.pages
      .flatMap((page) => page.questions)
      .find((question) => question.id === "success");
    if (!success) throw new Error("Discovery needs a success question");
    success.required = false;
    const { onRepair } = renderDraft(broken);

    expect(
      screen.getByRole("heading", {
        name: "Advarsel: De faste spørsmålene passer ikke lenger til Discovery",
      }),
    ).toBeVisible();
    await userEvent.click(
      screen.getByRole("button", { name: "Gjenopprett de faste spørsmålene" }),
    );
    const repaired = onRepair.mock.lastCall?.[0].pages
      .flatMap((page) => page.questions)
      .find((question) => question.id === "success");
    expect(repaired).toMatchObject({ required: true });
  });
});
