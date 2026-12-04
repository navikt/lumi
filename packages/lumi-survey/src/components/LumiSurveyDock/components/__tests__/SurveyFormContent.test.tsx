import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { LumiSurveyQuestion } from "../../../../core";
import { SurveyFormContent } from "../SurveyFormContent.js";

// ---------------------------------------------------------------------------
// Mock – replace DockQuestionRenderer with a lightweight stub
// ---------------------------------------------------------------------------

vi.mock("../DockQuestionRenderer.js", () => ({
  DockQuestionRenderer: ({ question }: { question: LumiSurveyQuestion }) => (
    <div data-testid={`question-${question.id}`}>{question.prompt}</div>
  ),
}));

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const ratingQuestion: LumiSurveyQuestion = {
  id: "rating",
  type: "rating",
  prompt: "Hvor fornøyd er du?",
};

const textQuestion: LumiSurveyQuestion = {
  id: "feedback",
  type: "text",
  prompt: "Hva kan vi forbedre?",
};

const choiceQuestion: LumiSurveyQuestion = {
  id: "choice",
  type: "singleChoice",
  prompt: "Velg et alternativ",
  options: [
    { value: "a", label: "A" },
    { value: "b", label: "B" },
  ],
};

const allQuestions = [ratingQuestion, textQuestion, choiceQuestion];

function defaultProps(
  overrides: Partial<Parameters<typeof SurveyFormContent>[0]> = {},
): Parameters<typeof SurveyFormContent>[0] {
  return {
    // Form
    onSubmit: vi.fn((e) => {
      e.preventDefault();
      return Promise.resolve();
    }),
    isSubmitting: false,
    isSubmitBlocked: false,
    submitLabel: "Send",
    submitPendingLabel: "Sender…",

    // Questions
    orderedQuestions: allQuestions,
    answers: {},
    onQuestionChange: vi.fn(),
    validationMissing: [],

    // Grouped props
    stepNavigation: {
      isStepMode: false,
      currentStep: 0,
      canGoBack: false,
      canGoNext: true,
      isLastStep: false,
      nextLabel: "Neste",
      backLabel: "Tilbake",
    },
    progress: {
      showProgress: false,
      totalSteps: 3,
      hasBranching: false,
    },
    questionContext: {
      promptQuestionId: "rating",
      promptHeadingId: "heading-id",
      questionAnchorId: (questionId: string) => `survey-question-${questionId}`,
      validationErrorMessage: "Feltet er påkrevd",
      validationSummaryHeading: "Rett svarene før du fortsetter:",
      textTooLongErrorMessage: (maxLength: number) =>
        `Svaret kan være maks ${maxLength} tegn.`,
    },

    // Notices
    showPersonalDataNotice: false,
    hasTransportError: false,
    transportErrorMessage: "Kunne ikke sende tilbakemeldingen.",

    // Misc
    disabled: false,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("SurveyFormContent", () => {
  // ---- Form element ----

  describe("form element", () => {
    it("wraps the fields in a form and submits through it by default", async () => {
      const user = userEvent.setup();
      const onSubmit = vi.fn((event) => {
        event.preventDefault();
        return Promise.resolve();
      });
      const { container } = render(
        <SurveyFormContent {...defaultProps({ onSubmit })} />,
      );

      const submit = screen.getByRole("button", { name: "Send" });
      expect(container.querySelector("form")).toContainElement(submit);
      expect(submit).toHaveAttribute("type", "submit");
      await user.click(submit);

      expect(onSubmit).toHaveBeenCalledTimes(1);
      expect(onSubmit.mock.calls[0][0].type).toBe("submit");
    });

    it("renders no form when formless, and submits from the button", async () => {
      const user = userEvent.setup();
      const onSubmit = vi.fn(() => Promise.resolve());
      const { container } = render(
        <SurveyFormContent {...defaultProps({ onSubmit, formless: true })} />,
      );

      const submit = screen.getByRole("button", { name: "Send" });
      expect(container.querySelector("form")).toBeNull();
      expect(submit).toHaveAttribute("type", "button");
      await user.click(submit);

      expect(onSubmit).toHaveBeenCalledTimes(1);
      expect(onSubmit).toHaveBeenCalledWith();
    });

    it("submits from the button on the last step when formless", async () => {
      const user = userEvent.setup();
      const onSubmit = vi.fn(() => Promise.resolve());
      render(
        <SurveyFormContent
          {...defaultProps({
            onSubmit,
            formless: true,
            stepNavigation: {
              isStepMode: true,
              currentStep: 1,
              currentStepQuestion: textQuestion,
              canGoBack: true,
              canGoNext: true,
              isLastStep: true,
            },
          })}
        />,
      );

      const submit = screen.getByRole("button", { name: "Send" });
      expect(submit).toHaveAttribute("type", "button");
      expect(screen.getByRole("button", { name: "Tilbake" })).toHaveAttribute(
        "type",
        "button",
      );
      await user.click(submit);

      expect(onSubmit).toHaveBeenCalledTimes(1);
    });
  });

  // ---- Step mode ----

  describe("step mode", () => {
    it("renders only the current step question, not all questions", () => {
      render(
        <SurveyFormContent
          {...defaultProps({
            stepNavigation: {
              isStepMode: true,
              currentStepQuestion: ratingQuestion,
            },
          })}
        />,
      );

      expect(screen.getByTestId("question-rating")).toBeInTheDocument();
      expect(screen.queryByTestId("question-feedback")).not.toBeInTheDocument();
      expect(screen.queryByTestId("question-choice")).not.toBeInTheDocument();
    });

    it("shows Tilbake button when canGoBack is true", () => {
      render(
        <SurveyFormContent
          {...defaultProps({
            stepNavigation: {
              isStepMode: true,
              currentStepQuestion: textQuestion,
              canGoBack: true,
            },
          })}
        />,
      );

      expect(
        screen.getByRole("button", { name: /tilbake/i }),
      ).toBeInTheDocument();
    });

    it.each([
      ["by default", undefined, "primary", "secondary"],
      ["beside a secondary button", "secondary", "secondary", "tertiary"],
    ] as const)(
      "puts Tilbake one step below the button forward %s",
      (_description, buttonVariant, forward, back) => {
        render(
          <SurveyFormContent
            {...defaultProps({
              buttonVariant,
              stepNavigation: {
                isStepMode: true,
                currentStepQuestion: textQuestion,
                canGoBack: true,
              },
            })}
          />,
        );

        expect(screen.getByRole("button", { name: "Neste" })).toHaveAttribute(
          "data-variant",
          forward,
        );
        expect(screen.getByRole("button", { name: "Tilbake" })).toHaveAttribute(
          "data-variant",
          back,
        );
      },
    );

    it("does NOT show Tilbake button when canGoBack is false", () => {
      render(
        <SurveyFormContent
          {...defaultProps({
            stepNavigation: {
              isStepMode: true,
              currentStepQuestion: ratingQuestion,
              canGoBack: false,
            },
          })}
        />,
      );

      expect(
        screen.queryByRole("button", { name: /tilbake/i }),
      ).not.toBeInTheDocument();
    });

    it("shows submit button (submitLabel) when isLastStep is true instead of Neste", () => {
      render(
        <SurveyFormContent
          {...defaultProps({
            stepNavigation: {
              isStepMode: true,
              currentStepQuestion: choiceQuestion,
              isLastStep: true,
            },
          })}
        />,
      );

      expect(screen.getByRole("button", { name: /send/i })).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /neste/i }),
      ).not.toBeInTheDocument();
    });

    it("shows Neste button when isLastStep is false", () => {
      render(
        <SurveyFormContent
          {...defaultProps({
            stepNavigation: {
              isStepMode: true,
              currentStepQuestion: ratingQuestion,
              isLastStep: false,
            },
          })}
        />,
      );

      expect(
        screen.getByRole("button", { name: /neste/i }),
      ).toBeInTheDocument();
      // No submit button in non-last step
      expect(
        screen.queryByRole("button", { name: /^send$/i }),
      ).not.toBeInTheDocument();
    });

    it("calls onBack when Tilbake button is clicked", async () => {
      const user = userEvent.setup();
      const onBack = vi.fn();

      render(
        <SurveyFormContent
          {...defaultProps({
            stepNavigation: {
              isStepMode: true,
              currentStepQuestion: textQuestion,
              canGoBack: true,
              onBack,
            },
          })}
        />,
      );

      await user.click(screen.getByRole("button", { name: /tilbake/i }));
      expect(onBack).toHaveBeenCalledOnce();
    });
  });

  // ---- Single-page mode ----

  describe("single-page mode", () => {
    it("renders all questions", () => {
      render(<SurveyFormContent {...defaultProps()} />);

      expect(screen.getByTestId("question-rating")).toBeInTheDocument();
      expect(screen.getByTestId("question-feedback")).toBeInTheDocument();
      expect(screen.getByTestId("question-choice")).toBeInTheDocument();
    });

    it("shows the submit button", () => {
      render(<SurveyFormContent {...defaultProps()} />);

      expect(screen.getByRole("button", { name: /send/i })).toBeInTheDocument();
    });

    it("uses localized, cause-specific copy for mixed validation errors", () => {
      const requiredRating = { ...ratingQuestion, required: true };
      const limitedText = {
        ...textQuestion,
        required: true,
        maxLength: 5,
      };

      render(
        <SurveyFormContent
          {...defaultProps({
            orderedQuestions: [requiredRating, limitedText],
            answers: { feedback: "123456" },
            validationMissing: ["rating", "feedback"],
            questionContext: {
              promptQuestionId: "rating",
              promptHeadingId: "heading-id",
              questionAnchorId: (questionId: string) =>
                `survey-question-${questionId}`,
              validationErrorMessage: "This field is required",
              validationSummaryHeading: "Correct these answers:",
              textTooLongErrorMessage: (maxLength: number) =>
                `Answer must be at most ${maxLength} characters.`,
            },
          })}
        />,
      );

      expect(
        screen.getByRole("heading", { name: "Correct these answers:" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "Hvor fornøyd er du?" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("link", {
          name: "Hva kan vi forbedre?: Answer must be at most 5 characters.",
        }),
      ).toBeInTheDocument();
    });
  });

  // ---- Privacy notice ----

  it("shows privacy notice when showPersonalDataNotice is true", () => {
    render(
      <SurveyFormContent
        {...defaultProps({
          showPersonalDataNotice: true,
          personalDataNoticeBody: "Ikke skriv personopplysninger.",
        })}
      />,
    );

    expect(
      screen.getByText(/ikke skriv personopplysninger/i),
    ).toBeInTheDocument();

    // Alert should have warning variant (role="status" for non-urgent info)
    expect(
      screen
        .getByText(/ikke skriv personopplysninger/i)
        .closest('[role="status"]'),
    ).toBeInTheDocument();
  });

  it("does NOT show privacy notice when showPersonalDataNotice is false", () => {
    render(
      <SurveyFormContent
        {...defaultProps({
          showPersonalDataNotice: false,
          personalDataNoticeBody: "Ikke skriv personopplysninger.",
        })}
      />,
    );

    expect(
      screen.queryByText(/ikke skriv personopplysninger/i),
    ).not.toBeInTheDocument();
  });

  // ---- Transport error ----

  it("shows transport error when hasTransportError is true", () => {
    render(
      <SurveyFormContent
        {...defaultProps({
          hasTransportError: true,
          transportErrorMessage: "Kunne ikke sende tilbakemeldingen.",
        })}
      />,
    );

    expect(
      screen.getByText(/kunne ikke sende tilbakemeldingen/i),
    ).toBeInTheDocument();

    expect(
      screen
        .getByText(/kunne ikke sende tilbakemeldingen/i)
        .closest('[role="alert"]'),
    ).toBeInTheDocument();
  });

  it("does NOT show transport error when hasTransportError is false", () => {
    render(
      <SurveyFormContent
        {...defaultProps({
          hasTransportError: false,
          transportErrorMessage: "Kunne ikke sende tilbakemeldingen.",
        })}
      />,
    );

    expect(
      screen.queryByText(/kunne ikke sende tilbakemeldingen/i),
    ).not.toBeInTheDocument();
  });

  // ---- ProgressBar ----

  it("shows ProgressBar when showProgress is true in step mode", () => {
    render(
      <SurveyFormContent
        {...defaultProps({
          stepNavigation: {
            isStepMode: true,
            currentStep: 1,
            currentStepQuestion: ratingQuestion,
          },
          progress: {
            showProgress: true,
            totalSteps: 3,
            hasBranching: false,
          },
        })}
      />,
    );

    const progressBar = screen.getByRole("progressbar");
    expect(progressBar).toBeInTheDocument();
    expect(progressBar).toHaveAttribute(
      "aria-label",
      "Fremdrift i undersøkelsen",
    );
    expect(progressBar).toHaveAttribute("aria-valuetext", "Steg 2 av 3");
    expect(progressBar).toHaveAttribute("aria-valuenow", "2");
    expect(progressBar).toHaveAttribute("aria-valuemax", "3");

    const visibleStatus = screen.getByText("Steg 2 av 3");
    expect(visibleStatus).toHaveClass("aksel-body-short--small");
    expect(visibleStatus).toHaveAttribute("aria-hidden", "true");
    expect(visibleStatus).not.toHaveClass("aksel-typo--visually-hidden");
    expect(visibleStatus.parentElement).toBe(progressBar.parentElement);
  });

  it("shows ProgressBar on the first step", () => {
    render(
      <SurveyFormContent
        {...defaultProps({
          stepNavigation: {
            isStepMode: true,
            currentStep: 0,
            currentStepQuestion: ratingQuestion,
          },
          progress: {
            showProgress: true,
            totalSteps: 3,
            hasBranching: false,
          },
        })}
      />,
    );

    const progressBar = screen.getByRole("progressbar");
    expect(progressBar).toHaveAttribute(
      "aria-label",
      "Fremdrift i undersøkelsen",
    );
    expect(progressBar).toHaveAttribute("aria-valuenow", "1");
    expect(progressBar).toHaveAttribute("aria-valuemax", "3");
    expect(progressBar).toHaveAttribute("aria-valuetext", "Steg 1 av 3");
  });

  it("does not show ProgressBar when the survey has only one step", () => {
    render(
      <SurveyFormContent
        {...defaultProps({
          stepNavigation: {
            isStepMode: true,
            currentStep: 0,
            currentStepQuestion: ratingQuestion,
          },
          progress: {
            showProgress: true,
            totalSteps: 1,
            hasBranching: false,
          },
        })}
      />,
    );

    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("does not expose an estimated total as accessible text for branching", () => {
    render(
      <SurveyFormContent
        {...defaultProps({
          stepNavigation: {
            isStepMode: true,
            currentStep: 0,
            currentStepQuestion: ratingQuestion,
          },
          progress: {
            showProgress: true,
            totalSteps: 4,
            hasBranching: true,
          },
        })}
      />,
    );

    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.getByText("Fremdrift i undersøkelsen: Steg 1")).toHaveClass(
      "aksel-typo--visually-hidden",
    );

    const visibleStatus = screen.getByText("Steg 1");
    expect(visibleStatus).toHaveClass("aksel-body-short--small");
    expect(visibleStatus).toHaveAttribute("aria-hidden", "true");
    expect(visibleStatus).not.toHaveClass("aksel-typo--visually-hidden");

    expect(
      screen.queryByRole("progressbar", { hidden: true }),
    ).not.toBeInTheDocument();
  });

  it("shows the current branching step without promising a total or percentage", () => {
    render(
      <SurveyFormContent
        {...defaultProps({
          stepNavigation: {
            isStepMode: true,
            currentStep: 4,
            currentStepQuestion: choiceQuestion,
            isLastStep: true,
          },
          progress: {
            showProgress: true,
            totalSteps: 5,
            hasBranching: true,
          },
        })}
      />,
    );

    expect(screen.getByText("Steg 5")).toBeInTheDocument();
    expect(screen.queryByText(/av 5/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("progressbar", { hidden: true }),
    ).not.toBeInTheDocument();
  });

  it("does NOT show ProgressBar when showProgress is false", () => {
    render(
      <SurveyFormContent
        {...defaultProps({
          stepNavigation: {
            isStepMode: true,
            currentStep: 0,
            currentStepQuestion: ratingQuestion,
          },
          progress: {
            showProgress: false,
            totalSteps: 3,
          },
        })}
      />,
    );

    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("does not show ProgressBar outside step mode", () => {
    render(
      <SurveyFormContent
        {...defaultProps({
          progress: {
            showProgress: true,
            totalSteps: 3,
          },
        })}
      />,
    );

    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("waits to show ProgressBar until a question becomes visible", () => {
    const { rerender } = render(
      <SurveyFormContent
        {...defaultProps({
          stepNavigation: {
            isStepMode: true,
            currentStep: -1,
          },
          progress: {
            showProgress: true,
            totalSteps: 2,
          },
        })}
      />,
    );

    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();

    rerender(
      <SurveyFormContent
        {...defaultProps({
          stepNavigation: {
            isStepMode: true,
            currentStep: 0,
            currentStepQuestion: ratingQuestion,
          },
          progress: {
            showProgress: true,
            totalSteps: 2,
          },
        })}
      />,
    );

    expect(screen.getByRole("progressbar")).toHaveAttribute(
      "aria-valuetext",
      "Steg 1 av 2",
    );
  });
});
