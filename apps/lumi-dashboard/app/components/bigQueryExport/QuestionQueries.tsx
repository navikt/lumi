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
import {
  type BigQueryExportDestination,
  type BigQuerySurvey,
  includesFreeText,
  surveyKey,
} from "~/types/bigQueryExport";
import { ExternalLink, ExternalLinkButton } from "./ExternalLink";
import { BIGQUERY_GUIDE_URL, bigQueryConsoleUrl } from "./format";
import { NextSteps } from "./NextSteps";
import {
  canQuerySurvey,
  type QuestionSelection,
  questionSql,
  submissionSql,
} from "./questionSql";
import { SqlBlock } from "./SetupSql";
import { useTeamSurveys } from "./SurveyScope";
import { WeeklyComparison } from "./WeeklyComparison";

const queryLabels = {
  submission: {
    title: "Spørring for besvarelsen",
    copy: "Kopier spørring for besvarelsen",
    show: "Vis spørringen for besvarelsen",
  },
  week: {
    title: "Spørring for uketall",
    copy: "Kopier spørring for uketall",
    show: "Vis spørringen",
  },
  view: {
    title: "SQL for viewet",
    copy: "Kopier SQL for viewet",
    show: "Vis SQL for viewet",
  },
};

function Query({
  sql,
  kind,
  projectId,
}: {
  sql: string;
  kind: keyof typeof queryLabels;
  projectId: string;
}) {
  const { title, copy, show } = queryLabels[kind];
  return (
    <VStack gap="space-8">
      <HStack gap="space-8" wrap>
        <CopyButton
          data-color="accent"
          copyText={sql}
          text={copy}
          activeText="Kopiert"
          size="small"
        />
        <ExternalLinkButton href={bigQueryConsoleUrl(projectId)}>
          Åpne BigQuery
        </ExternalLinkButton>
      </HStack>
      <ReadMore size="small" header={show}>
        <SqlBlock sql={sql} title={title} />
      </ReadMore>
    </VStack>
  );
}

type QueryProps = {
  team: string;
  destination: BigQueryExportDestination;
};

export function QuestionQueries(props: QueryProps) {
  const [open, setOpen] = useState(false);
  return (
    <ReadMore header="SQL-eksempler" open={open} onOpenChange={setOpen}>
      {open && <QueryExamples {...props} />}
    </ReadMore>
  );
}

function QueryExamples({ team, destination }: QueryProps) {
  const [chosenApp, setApp] = useState("");
  const [chosenSurvey, setSurveyId] = useState("");
  const [chosenField, setFieldId] = useState("");
  const selected = destination.selectedSurveys;
  const { query, surveys } = useTeamSurveys(team, !selected);
  const choices = selected ?? surveys;
  const apps = [...new Set(choices.map((s) => s.app))].sort();
  const app = apps.includes(chosenApp)
    ? chosenApp
    : apps.length === 1
      ? apps[0]
      : "";
  const ids = choices
    .filter((s) => s.app === app)
    .map((s) => s.surveyId)
    .sort();
  const surveyId = ids.includes(chosenSurvey)
    ? chosenSurvey
    : ids.length === 1
      ? ids[0]
      : "";
  const survey = app && surveyId ? { app, surveyId } : null;
  const supported = !!survey && canQuerySurvey(destination, survey);
  const questions = useQuery({
    queryKey: ["bigQueryQuestions", team, app, surveyId],
    queryFn: () => fetchExportQuestions({ data: { team, app, surveyId } }),
    enabled: supported,
    staleTime: 60_000,
  });
  const fields = supported ? (questions.data ?? []) : [];
  const field =
    fields.find((q) => q.fieldId === chosenField) ??
    (fields.length === 1 ? fields[0] : undefined);
  const failed =
    !selected && query.isError
      ? query
      : supported && questions.isError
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
            Les svar i BigQuery
          </Heading>
          <BodyShort size="small">
            Velg app og survey for å se en besvarelse. Velg et spørsmål hvis du
            vil sammenligne uketall eller lage et view. Valgene her endrer ikke
            eksporten.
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
                {!selected && query.isPending ? "Henter apper …" : "Velg app"}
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
                {supported && questions.isPending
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
        {survey &&
          (supported ? (
            <SubmissionQuery
              key={surveyKey(survey)}
              destination={destination}
              survey={survey}
            />
          ) : (
            <UnsupportedIds />
          ))}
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
        ) : (selected || query.isSuccess) && !apps.length ? (
          <BodyShort size="small" role="status">
            Fant ingen surveyer i eksporten.
          </BodyShort>
        ) : supported && questions.data?.length === 0 ? (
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

function SubmissionQuery({
  destination,
  survey,
}: {
  destination: BigQueryExportDestination;
  survey: BigQuerySurvey;
}) {
  const [id, setId] = useState("");
  const sql = submissionSql(destination, survey, id.trim());

  return (
    <ReadMore header="Vis hele besvarelsen" size="small">
      <VStack gap="space-12">
        <BodyShort size="small">
          Kjør spørringen i BigQuery. Du får én rad per spørsmål i samme
          rekkefølge som svarene ble sendt inn. Flervalg står samlet. Datosvar
          er utelatt.{" "}
          {includesFreeText(destination, survey)
            ? "Spørringen viser fritekst og er bare til intern bruk."
            : "Fritekstsvar vises som NULL."}
        </BodyShort>
        <TextField
          label="Innsendings-ID (valgfritt)"
          description="Lim inn innsending_id fra BigQuery. Uten ID får du én besvarelse fra siste time med svar."
          size="small"
          autoComplete="off"
          spellCheck={false}
          value={id}
          onChange={(event) => setId(event.target.value)}
          error={!sql ? "Bruk 32 tegn med tall og bokstavene a–f." : undefined}
        />
        {sql && (
          <Query
            kind="submission"
            sql={sql}
            projectId={destination.projectId}
          />
        )}
      </VStack>
    </ReadMore>
  );
}

function UnsupportedIds() {
  return (
    <InlineMessage status="warning">
      Lumi kan ikke lage SQL for disse ID-ene.{" "}
      <ExternalLink href={`${BIGQUERY_GUIDE_URL}#sporringer`}>
        Se eksemplene i guiden
      </ExternalLink>
    </InlineMessage>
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
  if (!sql) return <UnsupportedIds />;
  return (
    <VStack gap="space-16">
      <Box background="neutral-soft" padding="space-16" borderRadius="8">
        <HGrid columns={{ xs: 1, md: 2 }} gap="space-20">
          <VStack gap="space-8">
            <Heading level="3" size="small">
              Sammenlign med Lumi
            </Heading>
            <BodyShort size="small">
              Kjør spørringen i BigQuery. Finn samme dato i kolonnen{" "}
              <code>uke</code> og sammenlign antall per verdi.
              {selection.fieldType === "MULTI_CHOICE" &&
                " Ved flervalg telles hvert valgte alternativ én gang."}
            </BodyShort>
            <Query
              sql={sql.counts}
              kind="week"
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
            Viewet viser enkeltsvar med dato for dette spørsmålet, uten fritekst
            og innsendings-ID. Sjekk innholdet før teamet gir andre tilgang.
            SQL-en oppretter bare viewet.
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
                kind="view"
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
