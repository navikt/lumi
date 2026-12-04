import {
  BodyShort,
  InlineMessage,
  ToggleGroup,
  VStack,
} from "@navikt/ds-react";
import type {
  InlineButtonVariant,
  SurveyDisplayMode,
  SurveyPresentation,
} from "~/types/surveyAuthoring";
import styles from "./verksted.module.css";

/** How wide the preview shows a survey that stands at the content. */
export type InlinePreviewWidth = "full" | "mobile";

/** The names the author sees for the two display modes. */
export const DISPLAY_MODE_LABELS: Record<SurveyDisplayMode, string> = {
  dock: "Flytende panel",
  inline: "Ved innholdet",
};

export interface PresentationControlsProps {
  presentation: SurveyPresentation;
  /**
   * Changes the choice that is saved with the draft, and is only called when
   * the choice changes. Leave it out where the presentation is frozen, as in
   * a shared version: the controls then only choose the width of the
   * preview.
   */
  onChange?: (presentation: SurveyPresentation) => void;
  /**
   * True when the API did not say which display the draft has. The choice
   * cannot be changed then: a change would replace a choice nobody has seen.
   */
  unknown?: boolean;
  inlineWidth: InlinePreviewWidth;
  onInlineWidthChange: (width: InlinePreviewWidth) => void;
  /** The button of a survey at the content. The secondary one when left out. */
  buttonVariant?: InlineButtonVariant;
  /**
   * Changes the button the preview and the example for the app use. Leave it
   * out where nothing keeps the choice: the button is not stored with the
   * draft, so the editor shows the secondary one.
   */
  onButtonVariantChange?: (variant: InlineButtonVariant) => void;
}

/**
 * The choice of where the survey is shown, placed at the preview it changes.
 * Switching between the two only changes the presentation: questions, pages
 * and logic live in the document, which is not touched.
 */
export function PresentationControls({
  presentation,
  onChange,
  unknown = false,
  inlineWidth,
  onInlineWidthChange,
  buttonVariant = "secondary",
  onButtonVariantChange,
}: PresentationControlsProps) {
  const isInline = presentation.mode === "inline";
  if (onChange && unknown) {
    return (
      <div className={styles.presentationControls}>
        <InlineMessage status="warning" size="small">
          Visningsvalget kunne ikke hentes, så forhåndsvisningen viser{" "}
          {DISPLAY_MODE_LABELS[presentation.mode].toLowerCase()}. Last siden på
          nytt for å se og endre valget.
        </InlineMessage>
      </div>
    );
  }
  if (!onChange && !isInline) return null;

  return (
    <div className={styles.presentationControls}>
      {onChange ? (
        <ToggleGroup
          label="Visning"
          size="small"
          value={presentation.mode}
          onChange={(mode) => onChange({ mode: mode as SurveyDisplayMode })}
        >
          <ToggleGroup.Item value="dock" label={DISPLAY_MODE_LABELS.dock} />
          <ToggleGroup.Item value="inline" label={DISPLAY_MODE_LABELS.inline} />
        </ToggleGroup>
      ) : null}
      {isInline ? (
        <ToggleGroup
          label="Bredde i forhåndsvisningen"
          size="small"
          value={inlineWidth}
          onChange={(width) => onInlineWidthChange(width as InlinePreviewWidth)}
        >
          <ToggleGroup.Item value="full" label="Full bredde" />
          <ToggleGroup.Item value="mobile" label="Mobil" />
        </ToggleGroup>
      ) : null}
      {isInline && onButtonVariantChange ? (
        <VStack gap="space-4">
          <ToggleGroup
            label="Knapp i surveyen"
            size="small"
            value={buttonVariant}
            onChange={(variant) =>
              onButtonVariantChange(variant as InlineButtonVariant)
            }
          >
            <ToggleGroup.Item value="secondary" label="Sekundær" />
            <ToggleGroup.Item value="primary" label="Primær" />
          </ToggleGroup>
          <BodyShort size="small" textColor="subtle">
            Velg sekundær når siden har en primærknapp fra før. Valget følger
            med i lenken til versjonen og i eksempelet for appen.
          </BodyShort>
        </VStack>
      ) : null}
    </div>
  );
}
