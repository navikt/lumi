import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import type { DashboardEnvironment } from "~/config/environments";
import { EnvironmentStripe, EnvironmentSwitcher } from "../EnvironmentSwitcher";

const FRONT_PAGES = {
  Prod: "https://lumi-dashboard.ansatt.nav.no/",
  Dev: "https://lumi-dashboard.ansatt.dev.nav.no/",
  Demo: "https://lumi-dashboard-demo.ekstern.dev.nav.no/",
};

/** Opens the menu behind the button that names the current environment. */
async function openSwitcher(current: DashboardEnvironment, label: string) {
  render(<EnvironmentSwitcher current={current} />);
  const switcher = screen.getByRole("navigation", { name: "Miljø" });
  await userEvent.click(within(switcher).getByRole("button", { name: label }));

  return Object.fromEntries(
    within(screen.getByRole("menu"))
      .getAllByRole("menuitem")
      .map((item) => [item.textContent, item.getAttribute("href")]),
  );
}

describe("EnvironmentSwitcher", () => {
  it.each([
    ["prod", "Prod"],
    ["dev", "Dev"],
    ["demo", "Demo"],
  ] as const)(
    "names %s on the button and links to the front page of the other two",
    async (current, label) => {
      const { [label]: _current, ...others } = FRONT_PAGES;

      expect(await openSwitcher(current, label)).toEqual(others);
    },
  );

  it("names a developer's machine and links to all three", async () => {
    expect(await openSwitcher("local", "Lokalt")).toEqual(FRONT_PAGES);
  });

  it("keeps the links out of the page until the menu is opened", () => {
    render(<EnvironmentSwitcher current="prod" />);

    expect(screen.queryByRole("menuitem")).not.toBeInTheDocument();
  });

  it.each([
    ["prod", "Prod", "neutral"],
    ["dev", "Dev", "warning"],
    ["demo", "Demo", "info"],
    ["local", "Lokalt", "neutral"],
  ] as const)("gives the button for %s its colour", (current, label, color) => {
    render(<EnvironmentSwitcher current={current} />);

    expect(screen.getByRole("button", { name: label })).toHaveAttribute(
      "data-color",
      color,
    );
  });
});

describe("EnvironmentStripe", () => {
  it.each([
    ["dev", "warning-strong"],
    ["demo", "info-strong"],
  ] as const)("marks %s", (current, background) => {
    const { container } = render(<EnvironmentStripe current={current} />);

    const stripe = container.querySelector("[data-environment-stripe]");
    expect(stripe?.getAttribute("style")).toContain(background);
  });

  it.each(["prod", "local"] as const)("leaves %s calm", (current) => {
    const { container } = render(<EnvironmentStripe current={current} />);

    expect(container).toBeEmptyDOMElement();
  });
});
