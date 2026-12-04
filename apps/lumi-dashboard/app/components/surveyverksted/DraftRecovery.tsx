import { Alert, Box, Button, Heading, HStack, VStack } from "@navikt/ds-react";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import type { EditableDraft } from "~/types/surveyAuthoring";
import { downloadSurveyJson } from "~/utils/downloadSurveyJson";
import type { DraftBlockReason } from "~/utils/surveyAuthoringErrors";

export function DraftRecovery({
  reason,
  team,
  draft,
  presentationKnown,
}: {
  reason: DraftBlockReason;
  team: string;
  draft: EditableDraft;
  presentationKnown: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);

  const downloadDraft = () => {
    const copy = {
      ...draft,
      presentation: presentationKnown ? draft.presentation : undefined,
    };
    downloadSurveyJson(JSON.stringify(copy, null, 2), draft.surveyId, "utkast");
  };

  return (
    <Box as="main" className="main-container" padding="space-32">
      <VStack gap="space-16" align="start">
        <Heading level="1" size="medium" ref={heading} tabIndex={-1}>
          Redigeringen er stoppet
        </Heading>
        <Alert variant="warning">
          {reason === "deleted"
            ? "Utkastet er slettet. Last ned en kopi av dine endringer før du forlater siden."
            : "Utkastet har blitt endret et annet sted. Last ned en kopi av dine endringer før du åpner den lagrede versjonen."}
        </Alert>
        <HStack gap="space-12" align="center" wrap>
          <Button type="button" onClick={downloadDraft}>
            Last ned mitt utkast
          </Button>
          {reason === "conflict" && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => window.location.reload()}
            >
              Åpne lagret versjon
            </Button>
          )}
          <Link to="/surveyverksted" search={{ team }}>
            Til Surveyverksted
          </Link>
        </HStack>
      </VStack>
    </Box>
  );
}
