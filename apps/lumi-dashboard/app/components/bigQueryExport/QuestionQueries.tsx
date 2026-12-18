import {
  BodyShort,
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
import { ExternalLinkButton } from "./ExternalLink";
import { bigQueryConsoleUrl } from "./format";
import { questionSql } from "./questionSql";
import { SqlBlock } from "./SetupSql";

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
      <SqlBlock sql={sql} title={title} />
      <HStack gap="space-8" wrap>
        <CopyButton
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
  const [open, setOpen] = useState(false);
  const [app, setApp] = useState("");
  const [surveyId, setSurveyId] = useState("");
  const [fieldId, setFieldId] = useState("");
  const [viewName, setViewName] = useState("");
  const surveys = useQuery({
    queryKey: ["surveysByApp", { team }],
    queryFn: () => fetchSurveysByAppServerFn({ data: { team } }),
    enabled: open,
    staleTime: 60_000,
  });
  const apps = Object.keys(surveys.data ?? {}).sort();
  const ids = apps.includes(app) ? (surveys.data?.[app] ?? []) : [];
  const hasSurvey = ids.includes(surveyId);
  const questions = useQuery({
    queryKey: ["bigQueryQuestions", team, app, surveyId],
    queryFn: () => fetchExportQuestions({ data: { team, app, surveyId } }),
    enabled: open && hasSurvey,
  });
  const field = hasSurvey && questions.data?.find((q) => q.fieldId === fieldId);
  const sql =
    field && questionSql(destination, { app, surveyId, ...field }, viewName);
  return (
    <VStack gap="space-8">
      <Heading level="3" size="small">
        Sjekk uketallene i BigQuery
      </Heading>
      <BodyShort size="small">
        Sammenlign med samme spørsmål og periode i Lumi. Ved flervalg teller
        spørringen hvert valgte alternativ én gang.
      </BodyShort>
      <ReadMore
        header="Velg app, survey og spørsmål"
        open={open}
        onOpenChange={setOpen}
      >
        <VStack gap="space-16">
          <HGrid columns={{ xs: 1, md: 2 }} gap="space-12">
            <Select
              label="App"
              size="small"
              value={app}
              onChange={(event) => {
                setApp(event.target.value);
                setSurveyId("");
                setFieldId("");
                setViewName("");
              }}
            >
              <option value="">
                {surveys.isPending ? "Henter apper …" : "Velg app"}
              </option>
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
                setViewName("");
              }}
            >
              <option value="">Velg survey</option>
              {ids.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </Select>
          </HGrid>
          <Select
            label="Spørsmål"
            size="small"
            disabled={!hasSurvey}
            value={fieldId}
            onChange={(event) => {
              setFieldId(event.target.value);
              setViewName("");
            }}
          >
            <option value="">
              {hasSurvey && questions.isPending
                ? "Henter spørsmål …"
                : "Velg spørsmål"}
            </option>
            {questions.data?.map((q) => (
              <option key={q.fieldId} value={q.fieldId}>
                {q.label} ({q.fieldId})
              </option>
            ))}
          </Select>
          {surveys.isError || (hasSurvey && questions.isError) ? (
            <InlineMessage status="error">
              Lumi fikk ikke hentet valgene. Prøv igjen om litt.
            </InlineMessage>
          ) : (surveys.isSuccess && !apps.length) ||
            (app && !ids.length) ||
            (hasSurvey && questions.data?.length === 0) ? (
            <BodyShort size="small">
              Fant ingen vurderings- eller valgspørsmål for utvalget.
            </BodyShort>
          ) : null}
          {sql === null && (
            <InlineMessage status="warning">
              Lumi kan ikke lage SQL for disse ID-ene. Bruk eksempelet i guiden.
            </InlineMessage>
          )}
          {sql && (
            <>
              <Query
                sql={sql.counts}
                title="Spørring for uketall"
                projectId={destination.projectId}
              />
              <ReadMore header="Lag et view for deling" size="small">
                <VStack gap="space-12">
                  <BodyShort size="small">
                    Viewet viser enkeltsvar med dato for dette spørsmålet. Sjekk
                    innholdet før teamet gir andre tilgang. SQL-en oppretter
                    bare viewet.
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
                    <Query
                      sql={sql.view}
                      title="SQL for viewet"
                      projectId={destination.projectId}
                    />
                  )}
                </VStack>
              </ReadMore>
            </>
          )}
        </VStack>
      </ReadMore>
    </VStack>
  );
}
