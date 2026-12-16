import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  ShareDialog,
  type ShareDialogProps,
} from "~/components/surveyverksted/ShareDialog";

const props: ShareDialogProps = {
  open: true,
  onClose: () => {},
  status: "ready",
  validationMessage: null,
  validationLocation: null,
  nextRevisionNumber: 2,
  stats: { pages: 1, questions: 1 },
  document: {
    authoringSchemaVersion: 1,
    type: "custom",
    pages: [
      {
        id: "side",
        questions: [{ id: "s", type: "text", prompt: "Hva tenker du?" }],
      },
    ],
  },
  surveyId: "test",
  comparisonStatus: "ready",
  idCheck: { registered: false, changes: [], draftVersion: 1 },
  previousRevision: undefined,
  revisions: [],
  team: "team-esyfo",
  freezing: false,
  freezeError: null,
  onFreeze: () => {},
  onOpenSettings: () => {},
  saveErrorMessage: null,
  onRetrySave: () => {},
};

describe("ShareDialog", () => {
  it("explains a registered conflict before the first share and offers a new ID", async () => {
    const onFreeze = vi.fn();
    const onOpenSettings = vi.fn();
    render(
      <ShareDialog
        {...props}
        idCheck={{
          registered: true,
          draftVersion: 1,
          changes: [{ reason: "ADDED", fieldId: "s" }, { reason: "REMOVED" }],
        }}
        onFreeze={onFreeze}
        onOpenSettings={onOpenSettings}
      />,
    );
    expect(
      screen.getByText(/Side 1, spørsmål 1. Spørsmålet er lagt til/),
    ).toBeVisible();
    expect(screen.getByText(/spørsmål er fjernet/)).toBeVisible();
    expect(screen.queryByText(/Klar til å dele/)).not.toBeInTheDocument();
    const share = screen.getByRole("button", { name: "Del versjon 2" });
    expect(share).toBeDisabled();
    await userEvent.click(share);
    expect(onFreeze).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole("button", { name: "Endre survey-ID" }),
    );
    expect(onOpenSettings).toHaveBeenCalledOnce();
  });

  it("distinguishes moving and changing options and clears the warning for a matching ID", () => {
    const { rerender } = render(
      <ShareDialog
        {...props}
        idCheck={{
          registered: true,
          draftVersion: 1,
          changes: [{ reason: "OPTION_ORDER", fieldId: "s" }],
        }}
      />,
    );
    expect(
      screen.getByText(/Svaralternativene har byttet plass/),
    ).toBeVisible();
    rerender(
      <ShareDialog
        {...props}
        idCheck={{
          registered: true,
          draftVersion: 2,
          changes: [{ reason: "OPTIONS", fieldId: "s" }],
        }}
      />,
    );
    expect(screen.getByText(/svaralternativ er lagt til/)).toBeVisible();
    rerender(
      <ShareDialog
        {...props}
        idCheck={{
          registered: true,
          draftVersion: 3,
          changes: [],
        }}
      />,
    );
    expect(screen.queryByText(/Velg en ny survey-ID/)).not.toBeInTheDocument();
    expect(screen.getByText(/Strukturen stemmer/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Del versjon 2" })).toBeEnabled();
  });

  it("waits for the registered definition and rejects a check of another draft version", () => {
    const { rerender } = render(<ShareDialog {...props} idCheck="loading" />);
    const share = screen.getByRole("button", { name: "Del versjon 2" });
    expect(share).toBeDisabled();
    rerender(<ShareDialog {...props} idCheck="stale" />);
    expect(screen.getByText(/Last siden på nytt/)).toBeVisible();
    expect(share).toBeDisabled();
    rerender(<ShareDialog {...props} idCheck="unavailable" />);
    expect(screen.getByText(/Kunne ikke sjekke survey-ID-en/)).toBeVisible();
    expect(screen.queryByText(/Strukturen stemmer/)).not.toBeInTheDocument();
  });

  it("names the save failure and offers a retry instead of an eternal spinner", async () => {
    const onRetrySave = vi.fn();
    render(
      <ShareDialog
        {...props}
        status="save-error"
        saveErrorMessage="Too many requests"
        onRetrySave={onRetrySave}
      />,
    );
    expect(
      screen.getByText(/Utkastet ble ikke lagret: Too many requests/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Du kan dele når alt er lagret/),
    ).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Prøv å lagre igjen" }),
    );
    expect(onRetrySave).toHaveBeenCalledTimes(1);
  });

  it("waits for the comparison and permits sharing a draft when history is unavailable", async () => {
    const onFreeze = vi.fn();
    const { rerender } = render(
      <ShareDialog {...props} comparisonStatus="loading" onFreeze={onFreeze} />,
    );
    const share = screen.getByRole("button", { name: "Del versjon 2" });
    expect(share).toBeDisabled();
    expect(
      screen.getByText(/Sammenligner med tidligere delt versjon/),
    ).toBeInTheDocument();
    rerender(
      <ShareDialog
        {...props}
        comparisonStatus="unavailable"
        onFreeze={onFreeze}
      />,
    );
    expect(
      screen.getByText(/Kunne ikke hente tidligere delt versjon/),
    ).toBeInTheDocument();
    await userEvent.click(share);
    expect(onFreeze).toHaveBeenCalledOnce();
  });
});
