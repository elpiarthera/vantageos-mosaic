import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmDialog } from "./ConfirmDialog";
import corpus from "./eval-corpus.json";

// jsdom does not implement HTMLDialogElement.showModal / close natively in all versions.
// We patch it so tests can exercise the component without DOM errors.
beforeEach(() => {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    });
  }
  if (!HTMLDialogElement.prototype.close) {
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute("open");
    });
  }
});

afterEach(() => {
  cleanup();
});

// ─── Corpus-driven tests ────────────────────────────────────────────────────

describe("ConfirmDialog eval-corpus", () => {
  const [happy, edge, failure] = corpus;

  it("corpus happy — renders danger confirm button", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        {...(happy?.input as Parameters<typeof ConfirmDialog>[0])}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeTruthy();
    const confirmBtn = screen.getByText("Delete");
    expect(confirmBtn.className).toContain("bg-red-600");
  });

  it("corpus edge — renders default variant", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        {...(edge?.input as Parameters<typeof ConfirmDialog>[0])}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    const confirmBtn = screen.getByText("Yes");
    expect(confirmBtn.className).not.toContain("bg-red-600");
  });

  it("corpus failure — renders null on invalid props", () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const { container } = render(
      <ConfirmDialog
        {...(failure?.input as Parameters<typeof ConfirmDialog>[0])}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    expect(container.firstChild).toBeNull();
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });
});

// ─── Behaviour tests ────────────────────────────────────────────────────────

describe("ConfirmDialog behaviour", () => {
  const baseProps = {
    title: "Confirm delete",
    message: "This action is irreversible.",
    confirmLabel: "Confirm",
    cancelLabel: "Cancel",
    variant: "default" as const,
    locale: "en" as const,
  };

  it("calls onConfirm when confirm button is clicked", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<ConfirmDialog {...baseProps} onConfirm={onConfirm} onCancel={onCancel} />);
    fireEvent.click(screen.getByText("Confirm"));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("calls onCancel when cancel button is clicked", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<ConfirmDialog {...baseProps} onConfirm={onConfirm} onCancel={onCancel} />);
    fireEvent.click(screen.getByText("Cancel"));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("calls onCancel when ESC key is pressed", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<ConfirmDialog {...baseProps} onConfirm={onConfirm} onCancel={onCancel} />);
    const dialog = screen.getByRole("dialog");
    fireEvent.keyDown(dialog, { key: "Escape", code: "Escape" });
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("has correct ARIA attributes", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<ConfirmDialog {...baseProps} onConfirm={onConfirm} onCancel={onCancel} />);
    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    const titleEl = screen.getByText("Confirm delete");
    const labelledBy = dialog.getAttribute("aria-labelledby");
    expect(labelledBy).toBeTruthy();
    expect(titleEl.id).toBe(labelledBy);
    const messageEl = screen.getByText("This action is irreversible.");
    const describedBy = dialog.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    expect(messageEl.id).toBe(describedBy);
  });

  it("danger variant: confirm button has red classes", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <ConfirmDialog {...baseProps} variant="danger" onConfirm={onConfirm} onCancel={onCancel} />,
    );
    const confirmBtn = screen.getByText("Confirm");
    expect(confirmBtn.className).toContain("bg-red-600");
    expect(confirmBtn.className).toContain("text-white");
  });

  it("calls onCancel when clicking the dialog backdrop (target === dialog element)", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<ConfirmDialog {...baseProps} onConfirm={onConfirm} onCancel={onCancel} />);
    const dialog = screen.getByRole("dialog");
    // Simulate a click where e.target is the dialog itself (backdrop click)
    fireEvent.click(dialog, { target: dialog });
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("Enter on the confirm button does not cancel", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<ConfirmDialog {...baseProps} onConfirm={onConfirm} onCancel={onCancel} />);
    fireEvent.keyDown(screen.getByText("Confirm"), { key: "Enter" });
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("Escape with focus on a button inside the dialog calls onCancel (focus is always inside a modal dialog)", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<ConfirmDialog {...baseProps} onConfirm={onConfirm} onCancel={onCancel} />);
    const cancelBtn = screen.getByText("Cancel");
    cancelBtn.focus();
    fireEvent.keyDown(cancelBtn, { key: "Escape", code: "Escape" });
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe("ConfirmDialog: what does not dismiss it", () => {
  const open = () => {
    const onCancel = vi.fn();
    const view = render(
      <ConfirmDialog
        title="Delete the file"
        message="It cannot be undone."
        confirmLabel="Delete"
        cancelLabel="Keep"
        variant="danger"
        locale="en"
        onConfirm={vi.fn()}
        onCancel={onCancel}
      />,
    );
    return { onCancel, view, dialog: screen.getByRole("dialog") as HTMLDialogElement };
  };

  it("a key other than Escape", () => {
    const { onCancel, dialog } = open();
    fireEvent.keyDown(dialog, { key: "Enter" });
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("a click on a node a browser extension added inside the dialog", () => {
    const { onCancel, dialog } = open();
    const injected = dialog.appendChild(document.createElement("span"));
    fireEvent.click(injected);
    expect(onCancel).not.toHaveBeenCalled();
    injected.remove();
    fireEvent.click(dialog);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("is not closed a second time on unmount when it is already closed", () => {
    const { view, dialog } = open();
    dialog.removeAttribute("open");
    const close = vi.spyOn(HTMLDialogElement.prototype, "close").mockClear();
    view.unmount();
    expect(close).not.toHaveBeenCalled();
    close.mockRestore();
  });
});
