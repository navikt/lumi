/**
 * Names at the end of the answers the masking e2e tests work on.
 *
 * A masking is permanent, and the mock keeps its data for the whole run. A
 * test that masks therefore gets its own answer for each attempt, the first
 * and the two retries, so a retry starts from an answer that is not masked.
 */
export const REDACTION_FIXTURE_NAMES = {
  /** Opened and cancelled, never masked. */
  unmasked: "Ola Nordmann",
  desktop: ["Kari Hansen", "Per Olsen", "Anne Berg"],
  mobile: ["Nils Dahl", "Liv Strand", "Eva Lund"],
} as const;
