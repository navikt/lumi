import {
  Alert,
  BodyShort,
  CopyButton,
  Heading,
  List,
  VStack,
} from "@navikt/ds-react";
import type { BigQueryExportProblem } from "~/types/bigQueryExport";
import { ExternalLink } from "./ExternalLink";
import { bigQueryConsoleUrl, problemText } from "./format";
import { SetupSql, type SqlTarget } from "./SetupSql";

export function ProblemList({
  problems,
  heading,
  target,
  mode,
}: {
  problems: BigQueryExportProblem[];
  heading: string;
  target: SqlTarget;
  mode: "setup" | "edit" | "run";
}) {
  const context = { team: target.team, location: target.location };
  const accessDenied = problems.some(
    ({ code }) =>
      code === "DATASET_ACCESS_DENIED" || code === "TABLE_WRITE_DENIED",
  );
  const missing =
    problems.length === 1 && problems[0].code === "DATASET_NOT_FOUND";
  const single =
    problems.length === 1 ? problemText(problems[0], context) : undefined;
  return (
    <VStack gap="space-12">
      <Alert
        variant={missing && mode === "setup" ? "info" : "error"}
        size="small"
      >
        <Heading level="3" size="xsmall" spacing>
          {single?.title ?? heading}
        </Heading>
        {single ? (
          single.hint
        ) : (
          <List as="ul" size="small">
            {problems.map((problem) => {
              const text = problemText(problem, context);
              return (
                <List.Item
                  key={`${problem.code}:${problem.detail ?? ""}`}
                  title={text.title}
                >
                  {text.hint}
                </List.Item>
              );
            })}
          </List>
        )}
      </Alert>
      {accessDenied && target.serviceAccount && (
        <VStack gap="space-8">
          <BodyShort size="small" as="div">
            Tjenestekonto <code>{target.serviceAccount}</code>{" "}
            <CopyButton
              size="xsmall"
              title="Kopier tjenestekontoen"
              copyText={target.serviceAccount}
              activeText="Kopiert"
            />
          </BodyShort>
          <ExternalLink
            href={bigQueryConsoleUrl(target.projectId, target.datasetId)}
          >
            Åpne datasettet
          </ExternalLink>
        </VStack>
      )}
      {mode !== "edit" && missing && <SetupSql target={target} inputsValid />}
    </VStack>
  );
}
