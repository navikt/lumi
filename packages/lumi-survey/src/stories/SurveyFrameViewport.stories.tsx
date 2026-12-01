import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { createPortal } from "react-dom";
import { LumiSurveyDock } from "../components/LumiSurveyDock";
import { LumiSurveyInline } from "../components/LumiSurveyInline";
import type { SurveyDocumentV1 } from "../components/surveyTypes";
import type { LumiSurveySubmission } from "../core/types";

const survey: SurveyDocumentV1 = {
  authoringSchemaVersion: 1,
  type: "custom",
  pages: [
    {
      id: "side",
      questions: [
        {
          id: "mobil",
          type: "rating",
          variant: "emoji",
          prompt: "Spørsmål for mobil",
          visibleIf: {
            field: "METADATA",
            key: "deviceType",
            operator: "EQ",
            value: "mobile",
          },
        },
        {
          id: "nettbrett",
          type: "rating",
          variant: "emoji",
          prompt: "Spørsmål for nettbrett",
          visibleIf: {
            field: "METADATA",
            key: "deviceType",
            operator: "EQ",
            value: "tablet",
          },
        },
      ],
    },
  ],
};

function FrameSurvey({ kind }: { kind: "dock" | "inline" }) {
  const [width, setWidth] = useState(300);
  const [body, setBody] = useState<HTMLElement>();
  const [submission, setSubmission] = useState<LumiSurveySubmission>();
  const Survey = kind === "dock" ? LumiSurveyDock : LumiSurveyInline;

  return (
    <>
      <button type="button" onClick={() => setWidth(900)}>
        Utvid iframe
      </button>
      <iframe
        title="Survey i iframe"
        srcDoc="<!doctype html><html><body></body></html>"
        style={{ width, height: 380, border: 0, display: "block" }}
        onLoad={({ currentTarget }) => {
          const frame = currentTarget.contentWindow;
          if (!frame) return;
          // Exercise the viewport fallback without the browser's device hints.
          Object.defineProperties(frame.navigator, {
            userAgent: { value: "", configurable: true },
            userAgentData: { value: undefined, configurable: true },
          });
          setBody(frame.document.body);
        }}
      />
      {body &&
        createPortal(
          <Survey
            surveyId="iframe-viewport"
            survey={survey}
            transport={{
              submit: async (value) => setSubmission(value),
            }}
          />,
          body,
        )}
      <output data-testid="innsendt-kontekst">
        {JSON.stringify(submission?.transportPayload.context)}
      </output>
    </>
  );
}

const meta: Meta = {
  title: "Tester/Survey i iframe",
  tags: ["!dev", "!autodocs"],
};

export default meta;

export const Dock: StoryObj = { render: () => <FrameSurvey kind="dock" /> };
export const Inline: StoryObj = { render: () => <FrameSurvey kind="inline" /> };
