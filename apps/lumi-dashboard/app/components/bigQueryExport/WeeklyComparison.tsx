import { BodyShort, Heading, Table, VStack } from "@navikt/ds-react";
import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { fetchQuestionTrendServerFn } from "~/server/actions/fetchQuestionTrend";
import type { QuestionTrendResponse } from "~/types/api";
import { QuestionTrendParamsSchema } from "~/types/schemas";
import { toOsloDate } from "~/utils/dashboardPeriod";
import { bucketStart } from "~/utils/timeBuckets";
import { formatCount } from "./format";

// Leave out both partial weeks at the edges of the export window.
function completeWeeks(timestamp: string) {
  const date = toOsloDate(timestamp);
  if (!date) return null;
  const boundary = date.subtract(12, "month").format("YYYY-MM-DD");
  const monday = bucketStart(date.format("YYYY-MM-DD"), "week");
  return {
    fromDate: dayjs(bucketStart(boundary, "week"))
      .add(7, "day")
      .format("YYYY-MM-DD"),
    toDate: dayjs(monday).subtract(1, "day").format("YYYY-MM-DD"),
  };
}

export function WeeklyComparison({
  team,
  app,
  surveyId,
  fieldId,
  fieldType,
  exportedAt,
}: {
  team: string;
  app: string;
  surveyId: string;
  fieldId: string;
  fieldType: QuestionTrendResponse["fieldType"];
  exportedAt: string;
}) {
  const weeks = completeWeeks(exportedAt);
  const data = {
    team,
    app,
    surveyId,
    fieldId,
    interval: "week" as const,
    includeArchived: "true",
    ...weeks,
  };
  const supported =
    weeks !== null && QuestionTrendParamsSchema.safeParse(data).success;
  const trend = useQuery({
    queryKey: ["bigQueryComparison", data, exportedAt],
    queryFn: () => fetchQuestionTrendServerFn({ data }),
    enabled: supported,
    staleTime: 30_000,
    retry: false,
  });

  if (!supported || trend.isError)
    return (
      <BodyShort size="small">
        Lumi kunne ikke hente uketallene her. Du kan fortsatt kjøre spørringen i
        BigQuery.
      </BodyShort>
    );
  if (trend.isPending)
    return <BodyShort size="small">Henter uketall fra Lumi …</BodyShort>;

  const bucket = trend.data.buckets.at(-1);
  if (!bucket)
    return (
      <BodyShort size="small">
        Ingen hele uker har svar på dette spørsmålet. Spørringen tar også med
        deler av uker.
      </BodyShort>
    );
  const rating = fieldType === "RATING";
  // Match the SQL order. A choice with zero responses has no row in BigQuery.
  const counts = (
    rating
      ? Object.entries(bucket.ratingDistribution ?? {}).sort(
          ([a], [b]) => Number(a) - Number(b),
        )
      : Object.keys(bucket.distribution)
          .sort()
          .map((key) => [key, bucket.distribution[key].count] as const)
  ).filter(([, count]) => count > 0);
  if (
    trend.data.fieldId !== fieldId ||
    trend.data.fieldType !== fieldType ||
    bucket.masked ||
    !counts.length
  )
    return (
      <BodyShort size="small">
        Lumi kan ikke vise fordelingen for dette spørsmålet.
      </BodyShort>
    );

  return (
    <VStack gap="space-8">
      <Heading level="3" size="small">
        Tall i Lumi for uken fra {bucket.startDate}
      </Heading>
      <Table size="small" aria-label="Antall i Lumi per svarverdi">
        <Table.Header>
          <Table.Row>
            <Table.HeaderCell>
              {rating ? "rating_verdi" : "valg_id"}
            </Table.HeaderCell>
            <Table.HeaderCell align="right">antall</Table.HeaderCell>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {counts.map(([value, count]) => (
            <Table.Row key={value}>
              <Table.DataCell>{value}</Table.DataCell>
              <Table.DataCell align="right">
                {formatCount(count)}
              </Table.DataCell>
            </Table.Row>
          ))}
        </Table.Body>
      </Table>
      <BodyShort size="small" textColor="subtle">
        Dette er den siste hele uken med svar. Slettinger etter eksporten kan
        endre tallene i Lumi.
      </BodyShort>
    </VStack>
  );
}
