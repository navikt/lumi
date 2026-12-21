import {
  Alert,
  BodyShort,
  Box,
  CopyButton,
  HStack,
  Label,
  ReadMore,
  VStack,
} from "@navikt/ds-react";
import { useId } from "react";
import { ExternalLinkButton } from "./ExternalLink";
import { bigQueryConsoleUrl, type SetupSqlTarget, setupSql } from "./format";

export type SqlTarget = Omit<SetupSqlTarget, "serviceAccount"> & {
  serviceAccount: string | null | undefined;
};

const MISSING_SERVICE_ACCOUNT =
  "Lumi fant ikke tjenestekontoen sin, så SQL-en kan ikke lages akkurat nå. Last siden på nytt om litt.";

/** The SQL as text that wraps, so it never scrolls sideways on a phone. */
export function SqlBlock({
  sql,
  title = "SQL for BigQuery",
}: {
  sql: string;
  title?: string;
}) {
  const captionId = useId();
  return (
    <VStack
      as="figure"
      gap="space-8"
      aria-labelledby={captionId}
      style={{ margin: 0 }}
    >
      <Label as="figcaption" size="small" id={captionId}>
        {title}
      </Label>
      <Box
        as="pre"
        background="neutral-soft"
        borderWidth="1"
        borderColor="neutral-subtle"
        borderRadius="8"
        padding="space-16"
        style={{ margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
      >
        <BodyShort as="code" size="small">
          {sql}
        </BodyShort>
      </Box>
    </VStack>
  );
}

export function SetupSql({
  target,
  inputsValid,
}: {
  target: SqlTarget;
  inputsValid: boolean;
}) {
  const hintId = useId();
  if (!target.serviceAccount) {
    return (
      <Alert variant="warning" size="small">
        {MISSING_SERVICE_ACCOUNT}
      </Alert>
    );
  }

  const sql = inputsValid
    ? setupSql({ ...target, serviceAccount: target.serviceAccount })
    : null;
  const projectUrl = bigQueryConsoleUrl(target.projectId);
  return (
    <VStack gap="space-8">
      <BodyShort size="small">
        Kopier SQL-en og kjør hele skriptet i BigQuery. Du må kunne opprette
        datasett og gi tilgang. Skriptet lager et datasett i {target.location}{" "}
        og gir Lumi skrivetilgang bare der. Er navnet i bruk, stopper skriptet.
      </BodyShort>
      <HStack gap="space-8" align="center" wrap>
        <CopyButton
          copyText={sql ?? ""}
          text="Kopier SQL"
          activeText="SQL kopiert"
          size="small"
          data-color="accent"
          disabled={!sql}
          aria-describedby={sql ? undefined : hintId}
        />
        {sql && (
          <>
            <ExternalLinkButton href={projectUrl}>
              Åpne BigQuery
            </ExternalLinkButton>
            <CopyButton
              copyText={`Kan du opprette et eget datasett for Lumi i prosjektet ${target.projectId}? Du må kunne opprette datasett og gi tilgang i prosjektet. Kjør hele skriptet i BigQuery og gi beskjed når det er klart. Hvis datasettet finnes fra før, stopp og sjekk med teamet.\n\n${projectUrl}\n\n${sql}`}
              text="Kopier melding til kollega"
              activeText="Melding kopiert"
              size="small"
            />
          </>
        )}
      </HStack>
      {sql ? (
        <ReadMore header="Vis SQL-en" size="small">
          <SqlBlock sql={sql} />
        </ReadMore>
      ) : (
        <BodyShort size="small" textColor="subtle" id={hintId}>
          {inputsValid
            ? "Lumi fikk ikke laget SQL-en. Sjekk teamet og tjenestekontoen med team eSyfo."
            : "Fyll inn GCP-prosjekt og datasett for å kopiere SQL-en."}
        </BodyShort>
      )}
    </VStack>
  );
}
