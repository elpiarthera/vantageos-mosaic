import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TokenDisplayOnceModal } from "./TokenDisplayOnceModal";
import corpus from "./eval-corpus.json";

// Patch HTMLDialogElement for jsdom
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
  // Stub Clipboard API
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
    writable: true,
    configurable: true,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// ─── Corpus-driven tests ────────────────────────────────────────────────────

describe("TokenDisplayOnceModal eval-corpus", () => {
  const [happy, edge, failure] = corpus;

  it("corpus happy — renders token in code block with copy and close buttons", () => {
    const onClose = vi.fn();
    render(
      <TokenDisplayOnceModal
        {...(happy?.input as Parameters<typeof TokenDisplayOnceModal>[0])}
        onClose={onClose}
      />,
    );
    expect(screen.getByRole("dialog")).toBeTruthy();
    // Token is displayed (via code element content)
    const codeEl = document.querySelector("code");
    expect(codeEl).toBeTruthy();
    expect(screen.getByText("Copy token")).toBeTruthy();
    expect(screen.getByText("I have copied it")).toBeTruthy();
  });

  it("corpus edge — renders with single-char token and fr locale", () => {
    const onClose = vi.fn();
    render(
      <TokenDisplayOnceModal
        {...(edge?.input as Parameters<typeof TokenDisplayOnceModal>[0])}
        onClose={onClose}
      />,
    );
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText("Copier")).toBeTruthy();
    expect(screen.getByText("Fermer")).toBeTruthy();
  });

  it("corpus failure — renders null on invalid props", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const onClose = vi.fn();
    const { container } = render(
      <TokenDisplayOnceModal
        {...(failure?.input as Parameters<typeof TokenDisplayOnceModal>[0])}
        onClose={onClose}
      />,
    );
    expect(container.firstChild).toBeNull();
    expect(warnSpy).toHaveBeenCalled();
  });
});

// ─── Behaviour tests ────────────────────────────────────────────────────────

describe("TokenDisplayOnceModal behaviour", () => {
  const baseProps = {
    token: "tok_demo_xxx_safe_dummy",
    title: "Your API Token",
    warningMessage: "This token will only be shown once. Copy it now.",
    copyLabel: "Copy token",
    closeLabel: "Close",
    locale: "en" as const,
  };

  it("calls onClose when close button is clicked", () => {
    const onClose = vi.fn();
    render(<TokenDisplayOnceModal {...baseProps} onClose={onClose} />);
    fireEvent.click(screen.getByText("Close"));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("calls Clipboard API on copy click and shows ephemeral toast", async () => {
    const onClose = vi.fn();
    render(<TokenDisplayOnceModal {...baseProps} onClose={onClose} />);
    await act(async () => {
      fireEvent.click(screen.getByText("Copy token"));
    });
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("tok_demo_xxx_safe_dummy");
    // Ephemeral "Copied" toast appears
    expect(screen.getByText("Copied")).toBeTruthy();
    // Toast region uses aria-live polite (output element has implicit role="status")
    const liveRegion = document.querySelector("output");
    expect(liveRegion?.getAttribute("aria-live")).toBe("polite");
  });

  it("toast does NOT contain the token text", async () => {
    const onClose = vi.fn();
    render(<TokenDisplayOnceModal {...baseProps} onClose={onClose} />);
    await act(async () => {
      fireEvent.click(screen.getByText("Copy token"));
    });
    const liveRegion = document.querySelector("output");
    expect(liveRegion?.textContent).not.toContain("tok_demo_xxx_safe_dummy");
  });

  it("toast disappears after 2 seconds", async () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(<TokenDisplayOnceModal {...baseProps} onClose={onClose} />);
    await act(async () => {
      fireEvent.click(screen.getByText("Copy token"));
    });
    expect(screen.getByText("Copied")).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(2100);
    });
    expect(screen.queryByText("Copied")).toBeNull();
    vi.useRealTimers();
  });

  it("has correct ARIA attributes", () => {
    const onClose = vi.fn();
    render(<TokenDisplayOnceModal {...baseProps} onClose={onClose} />);
    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    const titleEl = screen.getByText("Your API Token");
    const labelledBy = dialog.getAttribute("aria-labelledby");
    expect(labelledBy).toBeTruthy();
    expect(titleEl.id).toBe(labelledBy);
    const warningEl = screen.getByText("This token will only be shown once. Copy it now.");
    const describedBy = dialog.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    expect(warningEl.id).toBe(describedBy);
  });

  it("token is NOT stored in data-* attributes", () => {
    const onClose = vi.fn();
    render(<TokenDisplayOnceModal {...baseProps} onClose={onClose} />);
    const allElements = document.querySelectorAll("*");
    for (const el of allElements) {
      const attrs = Array.from(el.attributes);
      for (const attr of attrs) {
        if (attr.name.startsWith("data-")) {
          expect(attr.value).not.toContain("tok_demo_xxx_safe_dummy");
        }
      }
    }
  });

  it("token is NOT in any innerHTML attribute string (no dangerouslySetInnerHTML)", () => {
    const onClose = vi.fn();
    render(<TokenDisplayOnceModal {...baseProps} onClose={onClose} />);
    // Verify no element uses innerHTML to display the token (only textContent via React)
    const codeEl = document.querySelector("code");
    expect(codeEl).toBeTruthy();
    // The code element's textContent contains the token (that is correct — it's displayed)
    // but it should NOT be embedded via dangerouslySetInnerHTML (verified by absence of script/XSS risk)
    expect(codeEl?.innerHTML).toBe("tok_demo_xxx_safe_dummy");
  });

  it("calls onClose when ESC key is pressed", () => {
    const onClose = vi.fn();
    render(<TokenDisplayOnceModal {...baseProps} onClose={onClose} />);
    const dialog = screen.getByRole("dialog");
    fireEvent.keyDown(dialog, { key: "Escape", code: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("calls onClose when clicking the dialog backdrop (target === dialog element)", () => {
    const onClose = vi.fn();
    render(<TokenDisplayOnceModal {...baseProps} onClose={onClose} />);
    const dialog = screen.getByRole("dialog");
    // Simulate backdrop click: e.target is the dialog itself
    fireEvent.click(dialog, { target: dialog });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("handles clipboard failure gracefully — copied stays false", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockRejectedValue(new Error("Clipboard denied")) },
      writable: true,
      configurable: true,
    });
    const onClose = vi.fn();
    render(<TokenDisplayOnceModal {...baseProps} onClose={onClose} />);
    await act(async () => {
      fireEvent.click(screen.getByText("Copy token"));
    });
    // Toast should NOT appear when copy fails
    expect(screen.queryByText("Copied")).toBeNull();
  });

  it("Enter on a button inside the dialog does not close it", () => {
    const onClose = vi.fn();
    render(<TokenDisplayOnceModal {...baseProps} onClose={onClose} />);
    const copyBtn = screen.getByText("Copy token");
    fireEvent.keyDown(copyBtn, { key: "Enter" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("Escape with focus on a button inside the dialog calls onClose (focus is always inside a modal dialog)", () => {
    const onClose = vi.fn();
    render(<TokenDisplayOnceModal {...baseProps} onClose={onClose} />);
    const copyBtn = screen.getByText("Copy token");
    copyBtn.focus();
    fireEvent.keyDown(copyBtn, { key: "Escape", code: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("TokenDisplayOnceModal metadata list", () => {
  const props = {
    token: "tok_demo_xxx_safe_dummy",
    title: "Your API Token",
    warningMessage: "Shown once.",
    copyLabel: "Copy token",
    closeLabel: "Close",
    locale: "en" as const,
  };

  it("lists scope, expiry and fingerprint when given", () => {
    render(
      <TokenDisplayOnceModal
        {...props}
        scope="read:tasks"
        expiresAt="2026-12-31"
        fingerprint="ab:cd:ef"
        onClose={vi.fn()}
      />,
    );
    expect(screen.queryAllByText("read:tasks")).toHaveLength(1);
    expect(screen.queryAllByText("2026-12-31")).toHaveLength(1);
    expect(screen.queryAllByText("ab:cd:ef")).toHaveLength(1);
  });

  it("lists only the metadata that is present", () => {
    render(<TokenDisplayOnceModal {...props} expiresAt="2026-12-31" onClose={vi.fn()} />);
    expect(screen.queryAllByText("2026-12-31")).toHaveLength(1);
    expect(screen.queryAllByText(/^Scope/)).toHaveLength(0);
    expect(screen.queryAllByText(/^Fingerprint/)).toHaveLength(0);
  });

  it("renders no metadata list when none is given", () => {
    const { container } = render(<TokenDisplayOnceModal {...props} onClose={vi.fn()} />);
    expect(container.ownerDocument.querySelector("dl")).toBeNull();
  });
});

describe("TokenDisplayOnceModal metadata list — no expiry", () => {
  it("lists scope and fingerprint without an expiry row", () => {
    render(
      <TokenDisplayOnceModal
        token="tok_demo_xxx_safe_dummy"
        title="Your API Token"
        warningMessage="Shown once."
        copyLabel="Copy token"
        closeLabel="Close"
        locale="en"
        scope="read:tasks"
        fingerprint="ab:cd:ef"
        onClose={vi.fn()}
      />,
    );
    expect(screen.queryAllByText("read:tasks")).toHaveLength(1);
    expect(screen.queryAllByText("ab:cd:ef")).toHaveLength(1);
    expect(screen.queryAllByText(/^Expires/)).toHaveLength(0);
  });
});

describe("TokenDisplayOnceModal: what does not dismiss it", () => {
  const open = () => {
    const onClose = vi.fn();
    const view = render(
      <TokenDisplayOnceModal
        title="New token"
        token="demo-value"
        warningMessage="Shown once."
        copyLabel="Copy"
        closeLabel="Close"
        locale="en"
        onClose={onClose}
      />,
    );
    return { onClose, view, dialog: screen.getByRole("dialog") as HTMLDialogElement };
  };

  it("a key other than Escape", () => {
    const { onClose, dialog } = open();
    fireEvent.keyDown(dialog, { key: "Enter" });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("a click on a node a browser extension added inside the dialog", () => {
    const { onClose, dialog } = open();
    const injected = dialog.appendChild(document.createElement("span"));
    fireEvent.click(injected);
    expect(onClose).not.toHaveBeenCalled();
    injected.remove();
    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(1);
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
