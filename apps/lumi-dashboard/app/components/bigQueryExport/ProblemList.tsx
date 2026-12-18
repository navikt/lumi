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
  showCreate = false,
}: {
  problems: BigQueryExportProblem[];
  heading: string;
  target: SqlTarget;
  showCreate?: boolean;
}) {
  const context = { team: target.team, location: target.location };
  const accessDenied = problems.some(
    ({ code }) =>
      code === "DATASET_ACCESS_DENIED" || code === "TABLE_WRITE_DENIED",
  );
  const missing =
    problems.length === 1 && problems[0].code === "DATASET_NOT_FOUND";
  return (
    <VStack gap="space-12">
      <Alert variant="error" size="small">
        <Heading level="3" size="xsmall" spacing>
          {heading}
        </Heading>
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
      </Alert>
      {accessDenied && target.serviceAccount && (
        <BodyShort size="small" as="div">
          Tjenestekonto <code>{target.serviceAccount}</code>{" "}
          <CopyButton
            size="xsmall"
            title="Kopier tjenestekontoen"
            copyText={target.serviceAccount}
            activeText="Kopiert"
          />{" "}
          <ExternalLink
            href={bigQueryConsoleUrl(target.projectId, target.datasetId)}
          >
            Åpne datasettet
          </ExternalLink>
        </BodyShort>
      )}
      {showCreate && missing && <SetupSql target={target} inputsValid />}
    </VStack>
  );
}
