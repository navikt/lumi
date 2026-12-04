import { ChevronDownIcon } from "@navikt/aksel-icons";
import { ActionMenu, Box, Button, Hide } from "@navikt/ds-react";

import {
  type DashboardEnvironment,
  DEPLOYED_ENVIRONMENTS,
} from "~/config/environments";

/**
 * Prod is the normal case and stays neutral. Dev and the demo get a strong
 * colour, so a glance tells them from prod.
 */
const TRIGGER_STYLE = {
  prod: { color: "neutral", variant: "secondary" },
  dev: { color: "warning", variant: "primary" },
  demo: { color: "info", variant: "primary" },
  local: { color: "neutral", variant: "secondary" },
} as const satisfies Record<DashboardEnvironment, object>;

const STRIPE_BACKGROUND: Partial<
  Record<DashboardEnvironment, "warning-strong" | "info-strong">
> = {
  dev: "warning-strong",
  demo: "info-strong",
};

/** A coloured line across the top of the header in dev and the demo. */
export function EnvironmentStripe({
  current,
}: {
  current: DashboardEnvironment;
}) {
  const background = STRIPE_BACKGROUND[current];
  if (!background) return null;
  return (
    <Box
      background={background}
      paddingBlock="space-2"
      data-environment-stripe={current}
    />
  );
}

/**
 * A button that names the environment this is, with a menu of links to the
 * front page of the others. The header has room for it from `lg`. Narrower
 * pages show the stripe alone.
 */
export function EnvironmentSwitcher({
  current,
}: {
  current: DashboardEnvironment;
}) {
  const currentLabel =
    DEPLOYED_ENVIRONMENTS.find(({ id }) => id === current)?.label ?? "Lokalt";

  return (
    <Hide below="lg" asChild>
      <nav aria-label="Miljø">
        <ActionMenu>
          <ActionMenu.Trigger>
            <Button
              type="button"
              size="xsmall"
              variant={TRIGGER_STYLE[current].variant}
              data-color={TRIGGER_STYLE[current].color}
              icon={<ChevronDownIcon aria-hidden />}
              iconPosition="right"
            >
              {currentLabel}
            </Button>
          </ActionMenu.Trigger>
          <ActionMenu.Content align="start">
            <ActionMenu.Group label="Bytt til">
              {DEPLOYED_ENVIRONMENTS.filter(({ id }) => id !== current).map(
                ({ id, label, url }) => (
                  <ActionMenu.Item key={id} as="a" href={url}>
                    {label}
                  </ActionMenu.Item>
                ),
              )}
            </ActionMenu.Group>
          </ActionMenu.Content>
        </ActionMenu>
      </nav>
    </Hide>
  );
}
