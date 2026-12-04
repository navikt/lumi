export const DEFAULT_COPY = {
  submitLabel: "Send",
  submitPendingLabel: "Sender…",
  cancelLabel: "Lukk",
  validationErrorMessage: "Du må svare på spørsmålet.",
  validationSummaryHeading: "Du må rette svarene før du kan fortsette:",
  textTooLongErrorMessage: (maxLength: number) =>
    `Svaret kan ikke være lengre enn ${maxLength} tegn.`,
  transportErrorMessage:
    "Kunne ikke sende tilbakemeldingen. Prøv igjen senere.",
  successTitle: "Takk for tilbakemeldingen!",
  successBody: undefined,
  successPrimaryLabel: "Lukk",
  minimizedButtonLabel: "Gi tilbakemelding",
};

/**
 * The submit label of an inline survey. The button stands on a page with its
 * own actions, so the label says what is sent.
 */
export const INLINE_SUBMIT_LABEL = "Send tilbakemelding";

/** Whether a submit label is built-in copy, in either component. */
export const isBuiltInSubmitLabel = (label: string): boolean =>
  label === DEFAULT_COPY.submitLabel || label === INLINE_SUBMIT_LABEL;

/**
 * The variant of the button that takes a survey forward: start, next and
 * submit.
 */
export type SurveyButtonVariant = "primary" | "secondary";

export const DEFAULT_PERSONAL_DATA_NOTICE =
  "Ikke skriv inn navn eller andre personopplysninger.";
