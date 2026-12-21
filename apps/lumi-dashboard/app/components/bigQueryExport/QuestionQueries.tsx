import {
  BodyShort,
  Box,
  Button,
  CopyButton,
  Heading,
  HGrid,
  HStack,
  InlineMessage,
  ReadMore,
  Select,
  TextField,
  VStack,
} from "@navikt/ds-react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { fetchExportQuestions } from "~/server/actions/fetchStats";
import { fetchSurveysByAppServerFn } from "~/server/actions/fetchSurveys";
import type { BigQueryExportDestination } from "~/types/bigQueryExport";
import { ExternalLink, ExternalLinkButton } from "./ExternalLink";
import { BIGQUERY_GUIDE_URL, bigQueryConsoleUrl } from "./format";
import { NextSteps } from "./NextSteps";
import { type QuestionSelection, questionSql } from "./questionSql";
import { SqlBlock } from "./SetupSql";
import { WeeklyComparison } from "./WeeklyComparison";

function Query({
  sql,
  title,
  projectId,
}: {
  sql: string;
  title: "Spørring for uketall" | "SQL for viewet";
  projectId: string;
}) {
  return (
    <VStack gap="space-8">
      <HStack gap="space-8" wrap>
        <CopyButton
          data-color="accent"
          copyText={sql}
          text={
            title === "SQL for viewet"
              ? "Kopier SQL for viewet"
              : "Kopier spørring for uketall"
          }
          activeText="Kopiert"
          size="small"
        />
        <ExternalLinkButton href={bigQueryConsoleUrl(projectId)}>
          Åpne BigQuery
        </ExternalLinkButton>
      </HStack>
      <ReadMore
        size="small"
        header={
          title === "SQL for viewet" ? "Vis SQL for viewet" : "Vis spørringen"
        }
      >
        <SqlBlock sql={sql} title={title} />
      </ReadMore>
    </VStack>
  );
}

export function QuestionQueries({
  team,
  destination,
}: {
  team: string;
  destination: BigQueryExportDestination;
}) {
  const [chosenApp, setApp] = useState("");
  const [chosenSurvey, setSurveyId] = useState("");
  const [chosenField, setFieldId] = useState("");
  const surveys = useQuery({
    queryKey: ["surveysByApp", { team }],
    queryFn: () => fetchSurveysByAppServerFn({ data: { team } }),
    staleTime: 60_000,
  });
  const apps = Object.keys(surveys.data ?? {}).sort();
  const app = apps.includes(chosenApp)
    ? chosenApp
    : apps.length === 1
      ? apps[0]
      : "";
  const ids = app ? (surveys.data?.[app] ?? []) : [];
  const surveyId = ids.includes(chosenSurvey)
    ? chosenSurvey
    : ids.length === 1
      ? ids[0]
      : "";
  const hasSurvey = ids.includes(surveyId);
  const questions = useQuery({
    queryKey: ["bigQueryQuestions", team, app, surveyId],
    queryFn: () => fetchExportQuestions({ data: { team, app, surveyId } }),
    enabled: hasSurvey,
    staleTime: 60_000,
  });
  const fields = hasSurvey ? (questions.data ?? []) : [];
  const field =
    fields.find((q) => q.fieldId === chosenField) ??
    (fields.length === 1 ? fields[0] : undefined);
  const failed = surveys.isError
    ? surveys
    : hasSurvey && questions.isError
      ? questions
      : null;
  return (
    <Box
      background="raised"
      borderWidth="1"
      borderColor="neutral-subtle"
      borderRadius="12"
      padding={{ xs: "space-16", md: "space-24" }}
    >
      <VStack gap="space-16">
        <VStack gap="space-4">
          <Heading level="2" size="medium">
            Sjekk uketallene i BigQuery
          </Heading>
          <BodyShort size="small">
            Velg ett spørsmål for å få en ferdig spørring. Du trenger ikke dele
            dataene.
          </BodyShort>
        </VStack>
        <HGrid
          columns={{
            xs: 1,
            md: "minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.5fr)",
          }}
          gap="space-12"
        >
          <Select
            label="App"
            size="small"
            value={app}
            onChange={(event) => {
              setApp(event.target.value);
              setSurveyId("");
              setFieldId("");
            }}
          >
            {apps.length !== 1 && (
              <option value="">
                {surveys.isPending ? "Henter apper …" : "Velg app"}
              </option>
            )}
            {apps.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
          <Select
            label="Survey"
            size="small"
            disabled={!app}
            value={surveyId}
            onChange={(event) => {
              setSurveyId(event.target.value);
              setFieldId("");
            }}
          >
            {ids.length !== 1 && <option value="">Velg survey</option>}
            {ids.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </Select>
          <Select
            label="Spørsmål"
            size="small"
            disabled={!fields.length}
            value={field?.fieldId ?? ""}
            onChange={(event) => {
              setFieldId(event.target.value);
            }}
          >
            {fields.length !== 1 && (
              <option value="">
                {hasSurvey && questions.isPending
                  ? "Henter spørsmål …"
                  : "Velg spørsmål"}
              </option>
            )}
            {fields.map((q) => (
              <option key={q.fieldId} value={q.fieldId}>
                {q.label} ({q.fieldId})
              </option>
            ))}
          </Select>
        </HGrid>
        {failed ? (
          <HStack align="center" gap="space-8" wrap>
            <InlineMessage status="error">
              Lumi fikk ikke hentet valgene.
            </InlineMessage>
            <Button
              size="small"
              variant="tertiary"
              loading={failed.isFetching}
              onClick={() => void failed.refetch()}
            >
              Prøv igjen
            </Button>
          </HStack>
        ) : (surveys.isSuccess && !apps.length) ||
          (app && !ids.length) ||
          (hasSurvey && questions.data?.length === 0) ? (
          <BodyShort size="small" role="status">
            Fant ingen vurderings- eller valgspørsmål for utvalget.
          </BodyShort>
        ) : (
          field && (
            <SelectedQuestion
              key={JSON.stringify([
                app,
                surveyId,
                field.fieldId,
                field.fieldType,
              ])}
              team={team}
              destination={destination}
              selection={{ app, surveyId, ...field }}
            />
          )
        )}
      </VStack>
    </Box>
  );
}

function SelectedQuestion({
  team,
  destination,
  selection,
}: {
  team: string;
  destination: BigQueryExportDestination;
  selection: QuestionSelection;
}) {
  const [viewName, setViewName] = useState("");
  const sql = questionSql(destination, selection, viewName);
  if (!sql)
    return (
      <InlineMessage status="warning">
        Lumi kan ikke lage SQL for disse ID-ene.{" "}
        <ExternalLink href={`${BIGQUERY_GUIDE_URL}#sporringer`}>
          Se eksemplene i guiden
        </ExternalLink>
      </InlineMessage>
    );
  return (
    <VStack gap="space-16">
      <Box background="neutral-soft" padding="space-16" borderRadius="8">
        <HGrid columns={{ xs: 1, md: 2 }} gap="space-20">
          <VStack gap="space-8">
            <Heading level="3" size="small">
              Kjør spørringen i BigQuery
            </Heading>
            <BodyShort size="small">
              Lim inn spørringen og velg Run. Finn samme dato i kolonnen{" "}
              <code>uke</code> og sammenlign antall per verdi.
              {selection.fieldType === "MULTI_CHOICE" &&
                " Ved flervalg telles hvert valgte alternativ én gang."}
            </BodyShort>
            <Query
              sql={sql.counts}
              title="Spørring for uketall"
              projectId={destination.projectId}
            />
          </VStack>
          <div aria-live="polite">
            {destination.lastSuccessAt && (
              <WeeklyComparison
                team={team}
                {...selection}
                exportedAt={destination.lastSuccessAt}
              />
            )}
          </div>
        </HGrid>
      </Box>
      <ReadMore header="Lag et view for deling" size="small">
        <VStack gap="space-12">
          <BodyShort size="small">
            Viewet viser enkeltsvar med dato for dette spørsmålet. Sjekk
            innholdet før teamet gir andre tilgang. SQL-en oppretter bare
            viewet.
          </BodyShort>
          <TextField
            label="Navn på viewet"
            size="small"
            value={viewName}
            description="Velg et ledig navn i datasettet."
            onChange={(event) => setViewName(event.target.value.trim())}
            error={
              viewName && !sql.view
                ? "Velg et annet navn. Bruk inntil 100 bokstaver (a–z), tall og understrek. Start med en bokstav eller understrek."
                : undefined
            }
          />
          {sql.view && (
            <>
              <Query
                sql={sql.view}
                title="SQL for viewet"
                projectId={destination.projectId}
              />
              <NextSteps team={team} />
            </>
          )}
        </VStack>
      </ReadMore>
    </VStack>
  );
}
