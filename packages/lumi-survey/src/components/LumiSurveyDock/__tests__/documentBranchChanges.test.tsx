import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LumiSurveyInline } from "../../LumiSurveyInline/LumiSurveyInline.js";
import type { SurveyDocumentV1 } from "../../surveyTypes.js";
import { LumiSurveyDock } from "../LumiSurveyDock.js";

const survey: SurveyDocumentV1 = {
  authoringSchemaVersion: 1,
  type: "custom",
  pages: [
    {
      id: "root",
      questions: [
        {
          id: "q1",
          type: "singleChoice",
          prompt: "Har du gjennomført møtet?",
          required: true,
          options: [
            { value: "yes", label: "Gjennomført" },
            { value: "no", label: "Ikke gjennomført" },
          ],
        },
      ],
    },
    {
      id: "completed",
      questions: [
        {
          id: "q2",
          type: "text",
          prompt: "Hvordan gikk møtet?",
          visibleIf: { questionId: "q1", operator: "EQ", value: "yes" },
        },
      ],
    },
    {
      id: "reason",
      questions: [
        {
          id: "q3",
          type: "multiChoice",
          prompt: "Hvorfor ble møtet ikke gjennomført?",
          options: [{ value: "other", label: "Annen grunn" }],
          visibleIf: { questionId: "q1", operator: "EQ", value: "no" },
        },
      ],
    },
    {
      id: "details",
      questions: [
        {
          id: "q4",
          type: "text",
          prompt: "Beskriv grunnen",
          required: true,
          visibleIf: { questionId: "q3", operator: "CONTAINS", value: "other" },
        },
      ],
    },
    {
      id: "support",
      questions: [
        {
          id: "q5",
          type: "multiChoice",
          prompt: "Hva kunne hjulpet?",
          options: [{ value: "other", label: "Annen hjelp" }],
          visibleIf: { questionId: "q3", operator: "EXISTS" },
        },
      ],
    },
    {
      id: "supportDetails",
      questions: [
        {
          id: "q6",
          type: "text",
          prompt: "Beskriv hjelpen",
          required: true,
          visibleIf: { questionId: "q5", operator: "CONTAINS", value: "other" },
        },
      ],
    },
  ],
};

describe("document branch changes", () => {
  beforeEach(() => localStorage.clear());

  it.each([
    ["dock", LumiSurveyDock],
    ["inline", LumiSurveyInline],
  ] as const)(
    "%s uses browser metadata locally and submits only device groups",
    async (_placement, Survey) => {
      const width = vi
        .spyOn(window.screen, "width", "get")
        .mockReturnValue(1179);
      const height = vi
        .spyOn(window.screen, "height", "get")
        .mockReturnValue(2556);
      try {
        const user = userEvent.setup();
        const submit = vi.fn().mockResolvedValue(undefined);
        const onSubmitStart = vi.fn();
        render(
          <Survey
            surveyId="enhetsgrupper"
            transport={{ submit }}
            events={{ onSubmitStart }}
            survey={{
              authoringSchemaVersion: 1,
              pages: [
                {
                  id: "besok",
                  questions: [
                    {
                      id: "oppgave",
                      type: "text",
                      prompt: "Hva kom du for å gjøre?",
                      visibleIf: {
                        all: [
                          {
                            field: "METADATA",
                            key: "userAgent",
                            operator: "EXISTS",
                          },
                          {
                            field: "METADATA",
                            key: "viewport",
                            operator: "EXISTS",
                          },
                          {
                            field: "METADATA",
                            key: "screenResolution",
                            operator: "EXISTS",
                          },
                        ],
                      },
                    },
                  ],
                },
              ],
            }}
          />,
        );
        await user.type(await screen.findByRole("textbox"), "Søke");
        await user.click(screen.getByRole("button", { name: "Send" }));
        expect(submit).toHaveBeenCalledOnce();
        const submission = submit.mock.calls[0][0];
        expect(submission.transportPayload.answers).toMatchObject([
          { fieldId: "oppgave", value: { type: "text", text: "Søke" } },
        ]);
        const deviceContext = {
          deviceType: "desktop",
          screenResolutionBucket: "1920-2559",
        };
        expect(
          JSON.parse(JSON.stringify(submission.transportPayload.context)),
        ).toEqual(deviceContext);
        expect(submission.context).toEqual(deviceContext);
        expect(onSubmitStart.mock.calls[0][0].context).toEqual(deviceContext);
      } finally {
        width.mockRestore();
        height.mockRestore();
      }
    },
  );

  it.each([
    ["dock", LumiSurveyDock],
    ["inline", LumiSurveyInline],
  ] as const)(
    "%s returns to a required field that became visible on a previous page",
    async (_name, Survey) => {
      const user = userEvent.setup();
      const submit = vi.fn().mockResolvedValue(undefined);
      const onValidationFailed = vi.fn();
      const documentSurvey: SurveyDocumentV1 = {
        authoringSchemaVersion: 1,
        pages: [
          {
            id: "besok",
            questions: [
              { id: "tema", type: "text", prompt: "Hva gjaldt besøket?" },
              {
                id: "detaljer",
                type: "text",
                prompt: "Hva manglet?",
                required: true,
                visibleIf: {
                  field: "METADATA",
                  key: "mode",
                  operator: "EQ",
                  value: "on",
                },
              },
            ],
          },
          {
            id: "hjelp",
            questions: [
              { id: "hjelp", type: "text", prompt: "Fikk du hjelp?" },
            ],
          },
          {
            id: "slutt",
            questions: [{ id: "kommentar", type: "text", prompt: "Noe mer?" }],
          },
        ],
      };
      const surveyWithMode = (mode: string) => (
        <Survey
          surveyId="endrede-vilkar"
          survey={documentSurvey}
          context={{ tags: { mode } }}
          transport={{ submit }}
          events={{ onValidationFailed }}
        />
      );
      const { rerender } = render(surveyWithMode("off"));
      await user.click(await screen.findByRole("button", { name: "Neste" }));
      await user.click(screen.getByRole("button", { name: "Neste" }));
      await user.type(screen.getByRole("textbox"), "Alt annet var greit");
      rerender(surveyWithMode("on"));
      await user.click(screen.getByRole("button", { name: "Send" }));

      expect(submit).not.toHaveBeenCalled();
      expect(onValidationFailed).toHaveBeenCalledWith(["detaljer"]);
      const field = screen.getByRole("textbox", { name: /Hva manglet/ });
      expect(field).toHaveFocus();
      expect(field).toHaveAttribute("aria-invalid", "true");
      expect(screen.queryByRole("button", { name: "Tilbake" })).toBeNull();

      await user.type(field, "Åpningstider");
      await user.click(screen.getByRole("button", { name: "Neste" }));
      await user.click(screen.getByRole("button", { name: "Neste" }));
      expect(screen.getByRole("textbox")).toHaveValue("Alt annet var greit");
      await user.click(screen.getByRole("button", { name: "Send" }));
      expect(submit).toHaveBeenCalledTimes(1);
    },
  );

  it("removes closed descendants from navigation, validation and submission, while restoring cached input on return", async () => {
    const user = userEvent.setup();
    const submit = vi.fn().mockResolvedValue(undefined);
    render(
      <LumiSurveyDock
        surveyId="branch-change"
        survey={survey}
        transport={{ submit }}
        behavior={{ initialOpen: true, showProgress: true }}
      />,
    );
    await user.click(
      await screen.findByRole("radio", { name: "Ikke gjennomført" }),
    );
    await user.click(screen.getByRole("button", { name: "Neste" }));
    await user.click(screen.getByRole("checkbox", { name: "Annen grunn" }));
    await user.click(screen.getByRole("button", { name: "Neste" }));
    await user.type(screen.getByRole("textbox"), "Tidspunktet passet ikke");
    await user.click(screen.getByRole("button", { name: "Neste" }));
    await user.click(screen.getByRole("checkbox", { name: "Annen hjelp" }));
    await user.click(screen.getByRole("button", { name: "Neste" }));
    await user.type(screen.getByRole("textbox"), "Bedre planlegging");
    for (let index = 0; index < 4; index++)
      await user.click(screen.getByRole("button", { name: "Tilbake" }));
    await user.click(screen.getByRole("radio", { name: "Gjennomført" }));
    await user.click(screen.getByRole("button", { name: "Neste" }));
    expect(screen.getByRole("textbox")).toHaveAccessibleName(
      /Hvordan gikk møtet/,
    );
    expect(
      screen.queryByRole("button", { name: "Neste" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("progressbar", { hidden: true }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Tilbake" }));
    await user.click(screen.getByRole("radio", { name: "Ikke gjennomført" }));
    await user.click(screen.getByRole("button", { name: "Neste" }));
    expect(screen.getByRole("checkbox", { name: "Annen grunn" })).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Neste" }));
    expect(screen.getByRole("textbox")).toHaveValue("Tidspunktet passet ikke");
    // Clear a required descendant before closing the branch again: it must
    // neither block submission nor leak cached descendants into the payload.
    await user.clear(screen.getByRole("textbox"));
    await user.click(screen.getByRole("button", { name: "Tilbake" }));
    await user.click(screen.getByRole("button", { name: "Tilbake" }));
    await user.click(screen.getByRole("radio", { name: "Gjennomført" }));
    await user.click(screen.getByRole("button", { name: "Neste" }));
    await user.click(screen.getByRole("button", { name: /Send/ }));
    await waitFor(() => expect(submit).toHaveBeenCalledOnce());
    expect(submit.mock.calls[0][0].answers).toEqual({ q1: "yes" });
    expect(
      submit.mock.calls[0][0].transportPayload.answers.map(
        (answer: { fieldId: string }) => answer.fieldId,
      ),
    ).toEqual(["q1"]);
  });
});
