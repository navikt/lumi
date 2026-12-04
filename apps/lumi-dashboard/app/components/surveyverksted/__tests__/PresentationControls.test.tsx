import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type {
  InlineButtonVariant,
  SurveyPresentation,
} from "~/types/surveyAuthoring";
import {
  type InlinePreviewWidth,
  PresentationControls,
} from "../PresentationControls";

function renderControls(
  initial: SurveyPresentation,
  options: { readOnly?: boolean } = {},
) {
  const onChange = vi.fn<(presentation: SurveyPresentation) => void>();
  const onInlineWidthChange = vi.fn<(width: InlinePreviewWidth) => void>();
  // biome-ignore lint/correctness/noComponentHookFactories: Created once per test, outside React rendering, to isolate its state.
  function Controlled() {
    const [presentation, setPresentation] = useState(initial);
    const [width, setWidth] = useState<InlinePreviewWidth>("full");
    return (
      <PresentationControls
        presentation={presentation}
        onChange={
          options.readOnly
            ? undefined
            : (next) => {
                onChange(next);
                setPresentation(next);
              }
        }
        inlineWidth={width}
        onInlineWidthChange={(next) => {
          onInlineWidthChange(next);
          setWidth(next);
        }}
      />
    );
  }
  render(<Controlled />);
  return { onChange, onInlineWidthChange };
}

describe("PresentationControls", () => {
  it("offers the two display modes as one named choice", () => {
    renderControls({ mode: "dock" });

    const choice = screen.getByRole("radiogroup", { name: "Visning" });
    expect(choice).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Flytende panel" })).toBeChecked();
    expect(
      screen.getByRole("radio", { name: "Ved innholdet" }),
    ).not.toBeChecked();
    expect(
      screen.queryByRole("radiogroup", { name: "Bredde i forhåndsvisningen" }),
    ).toBeNull();
  });

  it("switches to the content and back with the keyboard", async () => {
    const user = userEvent.setup();
    const { onChange } = renderControls({
      mode: "dock",
    });

    await user.tab();
    expect(screen.getByRole("radio", { name: "Flytende panel" })).toHaveFocus();
    // The arrow keys move between the two, and Enter or Space chooses.
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "Ved innholdet" })).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(onChange).toHaveBeenLastCalledWith({
      mode: "inline",
    });
    await user.keyboard("{ArrowLeft}");
    await user.keyboard(" ");
    expect(onChange).toHaveBeenLastCalledWith({
      mode: "dock",
    });
  });

  it("lets the author try the survey at phone width and full width", async () => {
    const user = userEvent.setup();
    const { onInlineWidthChange, onChange } = renderControls({
      mode: "inline",
    });

    await user.click(screen.getByRole("radio", { name: "Mobil" }));
    expect(onInlineWidthChange).toHaveBeenLastCalledWith("mobile");
    await user.click(screen.getByRole("radio", { name: "Full bredde" }));
    expect(onInlineWidthChange).toHaveBeenLastCalledWith("full");
    // The width is a way to look at the survey. It is not saved.
    expect(onChange).not.toHaveBeenCalled();
  });

  it("only offers the width where the presentation is frozen", () => {
    renderControls({ mode: "inline" }, { readOnly: true });

    expect(screen.queryByRole("radiogroup", { name: "Visning" })).toBeNull();
    expect(
      screen.getByRole("radiogroup", { name: "Bredde i forhåndsvisningen" }),
    ).toBeInTheDocument();
  });

  it("offers no choice when the API did not say which display the draft has", () => {
    render(
      <PresentationControls
        presentation={{ mode: "dock" }}
        onChange={() => {}}
        unknown
        inlineWidth="full"
        onInlineWidthChange={() => {}}
      />,
    );

    // A choice made here would replace one that nobody has seen.
    expect(screen.queryByRole("radiogroup", { name: "Visning" })).toBeNull();
    expect(
      screen.getByText(
        /Visningsvalget kunne ikke hentes, så forhåndsvisningen viser flytende panel\. Last siden på nytt/,
      ),
    ).toBeInTheDocument();
  });

  it("offers no button choice where nothing keeps it", () => {
    renderControls({ mode: "inline" });

    expect(
      screen.queryByRole("radiogroup", { name: "Knapp i surveyen" }),
    ).toBeNull();
  });

  it("lets a shared version choose the button of a survey at the content", async () => {
    const user = userEvent.setup();
    const onButtonVariantChange =
      vi.fn<(variant: InlineButtonVariant) => void>();
    // biome-ignore lint/correctness/noComponentHookFactories: Created once per test, outside React rendering, to isolate its state.
    function Controlled() {
      const [variant, setVariant] = useState<InlineButtonVariant>("secondary");
      return (
        <PresentationControls
          presentation={{ mode: "inline" }}
          inlineWidth="full"
          onInlineWidthChange={() => {}}
          buttonVariant={variant}
          onButtonVariantChange={(next) => {
            onButtonVariantChange(next);
            setVariant(next);
          }}
        />
      );
    }
    render(<Controlled />);

    expect(
      screen.getByRole("radiogroup", { name: "Knapp i surveyen" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Sekundær" })).toBeChecked();
    expect(
      screen.getByText(/Velg sekundær når siden har en primærknapp fra før\./),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "Primær" }));
    expect(onButtonVariantChange).toHaveBeenLastCalledWith("primary");
    expect(screen.getByRole("radio", { name: "Primær" })).toBeChecked();
  });

  it("offers no button choice for the floating panel", () => {
    const { container } = render(
      <PresentationControls
        presentation={{ mode: "dock" }}
        inlineWidth="full"
        onInlineWidthChange={() => {}}
        onButtonVariantChange={() => {}}
      />,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it("shows nothing for a frozen floating panel", () => {
    const { container } = render(
      <PresentationControls
        presentation={{ mode: "dock" }}
        inlineWidth="full"
        onInlineWidthChange={() => {}}
      />,
    );

    expect(container).toBeEmptyDOMElement();
  });
});
