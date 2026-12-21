import {
  BodyShort,
  CopyButton,
  Heading,
  HStack,
  VStack,
} from "@navikt/ds-react";
import { ExternalLink } from "./ExternalLink";
import {
  BIGQUERY_GUIDE_URL,
  MARKETPLACE_NEW_PRODUCT_URL,
  METABASE_GUIDE_URL,
} from "./format";

export function NextSteps({ team }: { team: string }) {
  const productName = `Lumi: svar fra ${team}`;
  return (
    <VStack gap="space-8">
      <Heading level="3" size="small">
        Del viewet på Datamarkedsplassen
      </Heading>
      <BodyShort size="small">
        Sjekk radene i viewet før du legger det til i et dataprodukt. Merk at
        det inneholder personopplysninger. Alle i Nav kan lese beskrivelsen.
        Teamet godkjenner hvem som får lese dataene.
      </BodyShort>
      <HStack gap="space-8" align="center" wrap>
        <ExternalLink href={MARKETPLACE_NEW_PRODUCT_URL}>
          Åpne Datamarkedsplassen
        </ExternalLink>
        <CopyButton
          copyText={productName}
          text="Kopier forslag til navn"
          activeText="Navn kopiert"
          size="small"
        />
      </HStack>
      <BodyShort size="small">
        Gi hver person tilgang før du velger Legg til i Metabase. Gruppetilgang
        følger ikke med.
      </BodyShort>
      <HStack gap="space-16" wrap>
        <ExternalLink href={`${BIGQUERY_GUIDE_URL}#datamarkedsplassen`}>
          Slik deler du viewet
        </ExternalLink>
        <ExternalLink href={METABASE_GUIDE_URL}>
          Tilgang i Metabase
        </ExternalLink>
        <ExternalLink href={`${BIGQUERY_GUIDE_URL}#datafortelling`}>
          Lag en datafortelling
        </ExternalLink>
      </HStack>
    </VStack>
  );
}
