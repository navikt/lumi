import {
  BIGQUERY_DATASET_ID_PATTERN,
  type BigQueryExportProblem,
  type BigQueryExportRowCounts,
  GCP_PROJECT_ID_PATTERN,
} from "~/types/bigQueryExport";

export const BIGQUERY_GUIDE_URL =
  "https://navikt.github.io/lumi/dashboard/bigquery";
export const MARKETPLACE_NEW_PRODUCT_URL =
  "https://data.ansatt.nav.no/dataproduct/new";
export const METABASE_GUIDE_URL = "https://docs.knada.io/analyse/metabase/";
export const LUMI_SLACK_URL = "https://nav-it.slack.com/archives/C0AG2FKSSMD";

export const RATE_LIMIT_TEXT =
  "Det er gjort mange forsøk på kort tid. Vent et minutt og prøv igjen.";

/** The description the setup SQL gives the dataset. */
const DATASET_DESCRIPTION =
  "Svar fra Lumi. Lumi oppdaterer tabellene hver natt.";

const timestampFormat = new Intl.DateTimeFormat("nb-NO", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Oslo",
});

const clockFormat = new Intl.DateTimeFormat("nb-NO", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Europe/Oslo",
});

export function formatTimestamp(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : timestampFormat.format(date);
}

/** The time of day in Norwegian time, as HH:MM. */
export function formatClock(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = clockFormat.formatToParts(date);
  const part = (type: "hour" | "minute") =>
    parts.find((candidate) => candidate.type === type)?.value ?? "00";
  return `${part("hour")}:${part("minute")}`;
}

export function formatCount(value: number): string {
  return value.toLocaleString("no-NO");
}

export function rowSummary(rows: BigQueryExportRowCounts): string {
  const submissions =
    rows.innsendinger === 1
      ? "1 innsending"
      : `${formatCount(rows.innsendinger)} innsendinger`;
  const answers =
    rows.svar === 1 ? "1 svarverdi" : `${formatCount(rows.svar)} svarverdier`;
  const text =
    rows.fritekst == null
      ? ""
      : ` (inkl. ${formatCount(rows.fritekst)} fritekstsvar)`;
  return `${submissions} · ${answers}${text}`;
}

/** The next run as the team reads it: soon, or the planned time. */
export function nextRunText(
  iso: string | null | undefined,
  now: number = Date.now(),
): string | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return null;
  if (at - now < 2 * 60_000) return "Om litt";
  return formatTimestamp(iso);
}

/**
 * A queued run waits until a few minutes after the previous run started.
 * Says when it starts if that is more than a minute away, otherwise null.
 */
export function queuedText(
  iso: string | null | undefined,
  now: number = Date.now(),
): string | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  if (Number.isNaN(at) || at - now <= 60_000) return null;
  return `Kjøringen starter rundt kl. ${formatClock(iso)}`;
}

export interface SetupSqlTarget {
  projectId: string;
  datasetId: string;
  team: string;
  serviceAccount: string;
  location: string;
}

// CREATE must stop the script before GRANT if another dataset has this name.
export function setupSql({
  projectId,
  datasetId,
  team,
  serviceAccount,
  location,
}: SetupSqlTarget): string | null {
  if (
    !GCP_PROJECT_ID_PATTERN.test(projectId) ||
    !BIGQUERY_DATASET_ID_PATTERN.test(datasetId) ||
    !/^[a-z0-9_-]{1,63}$/.test(team) ||
    !/^[a-z0-9._-]+@[a-z0-9.-]+\.gserviceaccount\.com$/.test(serviceAccount) ||
    !/^[a-z0-9-]+$/.test(location)
  )
    return null;

  const dataset = `\`${projectId}.${datasetId}\``;
  return [
    `SET @@location = '${location}';`,
    "",
    `CREATE SCHEMA ${dataset}`,
    "  OPTIONS (",
    `    location = '${location}',`,
    `    labels = [('lumi-team', '${team}')],`,
    "    max_time_travel_hours = 48,",
    `    description = '${DATASET_DESCRIPTION}'`,
    "  );",
    "",
    "GRANT `roles/bigquery.dataEditor`",
    `  ON SCHEMA ${dataset}`,
    `  TO "serviceAccount:${serviceAccount}";`,
  ].join("\n");
}

export function bigQueryConsoleUrl(
  projectId: string,
  datasetId?: string,
): string {
  const url = new URL("https://console.cloud.google.com/bigquery");
  url.searchParams.set("project", projectId);
  if (datasetId) {
    url.searchParams.set("p", projectId);
    url.searchParams.set("d", datasetId);
    url.searchParams.set("page", "dataset");
  }
  return url.toString();
}

export interface ProblemText {
  title: string;
  hint: string;
}

const ACCESS_HINT =
  "Sjekk at datasettet bare brukes til Lumi. Gi Lumis tjenestekonto rollen BigQuery Data Editor på dette datasettet.";

/** What went wrong and what the team can do, for every problem code. */
export function problemText(
  problem: BigQueryExportProblem,
  { team, location }: { team: string; location: string },
): ProblemText {
  const detail = problem.detail ?? undefined;
  switch (problem.code) {
    case "PROJECT_NOT_TEAM_PROJECT":
      return {
        title: "Prosjektet er ikke teamets eget",
        hint: detail
          ? `Bruk ${detail}, som er prosjektet teamet har i Nais.`
          : "Prosjektet hører ikke til teamet i Nais. Sjekk prosjekt-ID-en under Innstillinger.",
      };
    case "DATASET_NOT_FOUND":
      return {
        title: "Lumi finner ikke datasettet",
        hint: "Sjekk navnet. Hvis datasettet mangler, kan du opprette det med SQL-en fra Lumi.",
      };
    case "DATASET_ACCESS_DENIED":
      return {
        title: "Lumi har ikke tilgang til datasettet",
        hint: ACCESS_HINT,
      };
    case "DATASET_WRONG_LOCATION":
      return {
        title: "Datasettet ligger i feil region",
        hint: `Datasettet ligger i ${detail ?? "en annen region"}. Velg et nytt navn og opprett et eget datasett i ${location}.`,
      };
    case "DATASET_TEAM_LABEL_MISSING":
      return {
        title: "Datasettet mangler label for teamet",
        hint: `Sjekk at datasettet bare brukes til Lumi før du setter labelen lumi-team til ${team} i BigQuery.`,
      };
    case "DATASET_TEAM_LABEL_MISMATCH":
      return {
        title: "Datasettet er merket for et annet team",
        hint: `Labelen lumi-team er ${detail ?? "et annet team"}. Velg et eget datasett for ${team}.`,
      };
    case "TABLE_WRITE_DENIED":
      return {
        title: "Lumi får ikke lage tabeller i datasettet",
        hint: ACCESS_HINT,
      };
    case "TABLE_NOT_CREATED_BY_LUMI":
      return {
        title: `Datasettet har allerede en tabell som heter ${detail ?? "det samme som Lumis tabeller"}`,
        hint: "Lumi overskriver ikke tabeller den ikke har laget selv. Bruk et eget datasett for Lumi.",
      };
    case "DATASET_NOT_DEDICATED":
      return {
        title: "Datasettet har andre tabeller",
        hint: `${
          detail
            ? `Datasettet har tabellen ${detail}, som Lumi ikke har laget.`
            : "Datasettet har tabeller som Lumi ikke har laget."
        } Lumi får skrivetilgang til hele datasettet, så bruk et eget datasett bare for Lumi. Views går fint.`,
      };
    case "DATASET_TIME_TRAVEL_TOO_LONG":
      return {
        title: "Datasettet tar vare på slettede data for lenge",
        hint: `BigQuery tar vare på slettede rader i ${
          detail ? `${detail} timer` : "mer enn 48 timer"
        } i dette datasettet. Sjekk at datasettet bare brukes til Lumi før du setter time travel til 48 timer i BigQuery.`,
      };
    case "TEAM_PROJECT_UNKNOWN":
      return {
        title: "Lumi fikk ikke sjekket prosjektet",
        hint: "Lumi fikk ikke slått opp teamets GCP-prosjekt i Nais. Prøv igjen om litt.",
      };
    case "EXPORT_JOB_DENIED":
      return {
        title: "Lumi fikk ikke kjøre eksporten",
        hint: "Lumi mangler tilgang til å kjøre jobber i BigQuery. Feilen er hos Lumi. Skriv i #lumi hvis den ikke går over.",
      };
    case "FREE_TEXT_NOT_REMOVED":
      return {
        title: "Lumi fikk ikke slettet den gamle tabellen fritekst",
        hint: "De nye tabellene er oppdatert. Den gamle tabellen fritekst ligger fortsatt i datasettet. Kontroller hvem som har tilgang, og velg Oppdater tabellene nå for å prøve igjen.",
      };
    case "BIGQUERY_UNAVAILABLE":
      return {
        title: "BigQuery svarte ikke",
        hint: "Prøv igjen om litt.",
      };
    case "LOAD_FAILED":
      return {
        title: "Lumi fikk ikke skrevet tabellene",
        hint: "Lumi prøver igjen automatisk, og team eSyfo får varsel om feilen.",
      };
    case "INTERNAL_ERROR":
      return {
        title: "Noe gikk galt i Lumi",
        hint: "Lumi prøver igjen automatisk, og team eSyfo får varsel om feilen.",
      };
  }
}
