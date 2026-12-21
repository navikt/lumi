import {
  BodyShort,
  Box,
  Button,
  Checkbox,
  HStack,
  InlineMessage,
  Radio,
  RadioGroup,
  ReadMore,
  Search,
  VStack,
} from "@navikt/ds-react";
import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { fetchSurveysByAppServerFn } from "~/server/actions/fetchSurveys";
import {
  type BigQuerySurvey,
  BigQuerySurveySchema,
  MAX_SELECTED_SURVEYS,
  surveyKey,
} from "~/types/bigQueryExport";

export function useTeamSurveys(team: string, enabled = true) {
  const query = useQuery({
    queryKey: ["surveysByApp", { team }],
    queryFn: () => fetchSurveysByAppServerFn({ data: { team } }),
    staleTime: 60_000,
    enabled,
  });
  const surveys = Object.entries(query.data ?? {}).flatMap(([app, ids]) =>
    ids.map((surveyId) => ({ app, surveyId })),
  );
  return { query, surveys };
}

function countLabel(count: number) {
  return count === 1 ? "1 survey" : `${count} surveyer`;
}

export function SurveySummary({
  team,
  selected,
}: {
  team: string;
  selected: BigQuerySurvey[] | null;
}) {
  const { surveys } = useTeamSurveys(team, !selected);
  const list = selected ?? surveys;
  if (!list.length) return <>Alle, også nye og arkiverte</>;
  return (
    <ReadMore
      size="small"
      header={
        selected
          ? `${countLabel(selected.length)} valgt`
          : "Alle, også nye og arkiverte"
      }
    >
      {!selected && (
        <BodyShort size="small">
          Lumi har registrert svar fra {countLabel(list.length)}.
        </BodyShort>
      )}
      <ul style={{ overflowWrap: "anywhere" }}>
        {list.map((survey) => (
          <li key={surveyKey(survey)}>
            {survey.app} / {survey.surveyId}
          </li>
        ))}
      </ul>
    </ReadMore>
  );
}

export function SurveyScope({
  team,
  editing,
  disabled,
  initial,
  selected,
  onChange,
}: {
  team: string;
  editing: boolean;
  disabled: boolean;
  initial: BigQuerySurvey[] | null;
  selected: BigQuerySurvey[] | null;
  onChange: (surveys: BigQuerySurvey[] | null) => void;
}) {
  const { query, surveys } = useTeamSurveys(team);
  const [filter, setFilter] = useState("");
  const previous = useRef<BigQuerySurvey[] | null>(null);
  const available = surveys.filter(
    (item) => BigQuerySurveySchema.safeParse(item).success,
  );
  const known = new Set(available.map(surveyKey));
  // A saved pair can disappear from the list when its last response expires.
  // Keep it selectable even if the list is temporarily unavailable.
  const choices = new Map(
    [...available, ...(initial ?? []), ...(selected ?? [])].map((item) => [
      surveyKey(item),
      item,
    ]),
  );
  const showFilter = choices.size > 10;
  const term = showFilter ? filter.trim().toLowerCase() : "";
  const checked = new Set(selected?.map(surveyKey));
  let hidden = 0;
  const groups = new Map<string, BigQuerySurvey[]>();
  for (const item of choices.values()) {
    if (
      term &&
      !item.app.toLowerCase().includes(term) &&
      !item.surveyId.toLowerCase().includes(term)
    ) {
      if (checked.has(surveyKey(item))) hidden++;
      continue;
    }
    const group = groups.get(item.app);
    if (group) group.push(item);
    else groups.set(item.app, [item]);
  }
  const toggle = (items: BigQuerySurvey[], include: boolean) => {
    if (!selected) return;
    const keys = new Set(items.map(surveyKey));
    const others = selected.filter((item) => !keys.has(surveyKey(item)));
    onChange(include ? [...others, ...items] : others);
  };

  return (
    <VStack gap="space-8">
      <RadioGroup
        legend="Hvilke surveyer vil du eksportere?"
        size="small"
        disabled={disabled}
        value={selected ? "selected" : "all"}
        onChange={(mode) => {
          if (mode === "all") {
            previous.current = selected;
            setFilter("");
            onChange(null);
          } else {
            const preselect =
              editing && available.length <= MAX_SELECTED_SURVEYS;
            onChange(
              previous.current ?? initial ?? (preselect ? available : []),
            );
          }
        }}
      >
        <HStack gap="space-16" wrap>
          <Radio value="all">Alle teamets surveyer</Radio>
          <Radio value="selected">Velg surveyer</Radio>
        </HStack>
      </RadioGroup>
      {selected ? (
        <>
          <BodyShort size="small">
            Bare avkryssede surveyer blir med, også om de arkiveres. Nye
            surveyer må velges her.
          </BodyShort>
          {query.isPending && (
            <BodyShort size="small">Henter surveyer …</BodyShort>
          )}
          {query.isError && (
            <HStack gap="space-8" align="center" wrap>
              <InlineMessage status="warning" size="small">
                Lumi fikk ikke hentet surveyene. Utvalget er beholdt.
              </InlineMessage>
              <Button
                size="xsmall"
                type="button"
                variant="secondary"
                loading={query.isFetching}
                onClick={() => void query.refetch()}
              >
                Hent surveyene på nytt
              </Button>
            </HStack>
          )}
          {query.isSuccess && !surveys.length && (
            <BodyShort size="small">
              Teamet har ingen registrerte svar ennå.
            </BodyShort>
          )}
          {available.length < surveys.length && (
            <InlineMessage status="warning" size="small">
              Enkelte surveyer har ugyldig appnavn eller ID og kan ikke velges
              enkeltvis.
            </InlineMessage>
          )}
          {showFilter && (
            <Search
              size="small"
              variant="simple"
              label="Filtrer på app eller survey-ID"
              hideLabel={false}
              value={filter}
              onChange={setFilter}
              disabled={disabled}
            />
          )}
          {term && groups.size === 0 && (
            <BodyShort size="small" role="status">
              Ingen treff. Prøv et annet søk.
            </BodyShort>
          )}
          {Array.from(groups, ([app, items]) => {
            const count = items.filter((item) =>
              checked.has(surveyKey(item)),
            ).length;
            return (
              <Box
                key={app}
                borderColor="neutral-subtle"
                borderWidth="1"
                borderRadius="8"
                padding="space-12"
                style={{ overflowWrap: "anywhere" }}
              >
                <VStack role="group" aria-label={app}>
                  {items.length > 1 ? (
                    <Checkbox
                      size="small"
                      checked={count === items.length}
                      indeterminate={count > 0 && count < items.length}
                      disabled={disabled}
                      onChange={() => toggle(items, count !== items.length)}
                    >
                      <strong>
                        {term ? "Alle treff i" : "Alle i"} {app}
                      </strong>{" "}
                      ({items.length})
                    </Checkbox>
                  ) : (
                    <BodyShort size="small" weight="semibold">
                      {app}
                    </BodyShort>
                  )}
                  <Box
                    paddingInline={
                      items.length > 1 ? "space-24 space-0" : undefined
                    }
                  >
                    {items.map((item) => (
                      <Checkbox
                        key={surveyKey(item)}
                        size="small"
                        checked={checked.has(surveyKey(item))}
                        disabled={disabled}
                        onChange={(event) =>
                          toggle([item], event.target.checked)
                        }
                        description={
                          query.isSuccess && !known.has(surveyKey(item))
                            ? "Ingen registrerte svar nå"
                            : undefined
                        }
                      >
                        {item.surveyId}
                      </Checkbox>
                    ))}
                  </Box>
                </VStack>
              </Box>
            );
          })}
          <div aria-live="polite">
            {selected.length === 0 ? (
              <InlineMessage status="info" size="small">
                Velg minst én survey.
                {editing && " Bruk «Stopp eksporten» for å stoppe alle."}
              </InlineMessage>
            ) : selected.length > MAX_SELECTED_SURVEYS ? (
              <InlineMessage status="error" size="small">
                Du kan velge opptil {MAX_SELECTED_SURVEYS} surveyer. Fjern{" "}
                {selected.length - MAX_SELECTED_SURVEYS} for å lagre.
              </InlineMessage>
            ) : (
              <BodyShort size="small" weight="semibold">
                {countLabel(selected.length)} valgt
                {hidden > 0 && ` · ${hidden} skjult av filteret`}
              </BodyShort>
            )}
          </div>
          {editing && (
            <BodyShort size="small">
              Svar fra surveyer du fjerner, forsvinner fra BigQuery ved neste
              vellykkede oppdatering.
            </BodyShort>
          )}
        </>
      ) : (
        <BodyShort size="small">
          Nye og arkiverte surveyer blir med.
          {!!surveys.length &&
            ` Lumi har registrert svar fra ${countLabel(surveys.length)}.`}
        </BodyShort>
      )}
    </VStack>
  );
}
