// i18nKeys: ConfigView.error.invalidConfig, ConfigView.error.invalidData, ConfigView.error.toolFailed, ConfigView.error.actionArgs

import React, { useState } from "react";
import { type MosaicLocale, t } from "../../i18n/strings.js";
import { useCallTool } from "../../runtimes/react/host/use-call-tool.js";
import {
  type ConfigToolResult,
  type ConfigViewBridge,
  type ViewConfigRowAction,
  pick,
  resolveActionArgs,
} from "../../view-config/view-config.js";

/** A visible refusal: what is wrong, by name. Never replaced by a default view. */
export function Refusal({
  kind,
  issues,
  locale,
}: {
  kind: "invalidConfig" | "invalidData";
  issues: string[];
  locale: MosaicLocale;
}) {
  const key =
    kind === "invalidConfig" ? "ConfigView.error.invalidConfig" : "ConfigView.error.invalidData";
  return (
    <div role="alert" lang={locale}>
      <strong>{t(key, locale)}</strong>
      <ul>
        {issues.slice(0, 5).map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Tool calls through the bridge, with the error state of the view. Built on `useCallTool` (the one
 * implementation of call / pending / failure, including the visible no-bridge failure): a failure
 * (thrown, or an `isError` result) becomes a visible message; arguments that cannot be resolved are
 * never sent.
 */
export function useToolRunner(bridge: ConfigViewBridge | undefined, locale: MosaicLocale) {
  const tool = useCallTool(bridge, { locale });
  // A message the view set itself (`setError`, unresolved action arguments) wins over the tool's
  // error until the next call; `null` defers to the tool.
  const [own, setOwn] = useState<{ message: string | undefined } | null>(null);
  const error = own ? own.message : tool.error?.message;
  const setError = (message: string | undefined) => setOwn({ message });

  /**
   * `quiet`: a failure is returned as `undefined` without writing the raw tool error to the view,
   * so the caller can recover and decide what the person sees.
   */
  async function call(
    name: string,
    args: Record<string, unknown>,
    opts: { quiet?: boolean } = {},
  ): Promise<ConfigToolResult | undefined> {
    setOwn(null);
    const outcome = await tool.call(name, args, { quiet: opts.quiet === true });
    return outcome.ok ? outcome.data : undefined;
  }

  async function runAction(
    action: ViewConfigRowAction,
    scope: { row?: unknown; record?: unknown },
  ): Promise<{ result: ConfigToolResult; args: Record<string, unknown> } | undefined> {
    const r = resolveActionArgs(action.args, scope);
    if (!r.ok) {
      setError(`${t("ConfigView.error.actionArgs", locale)}: ${r.missing}`);
      return undefined;
    }
    const result = await call(action.tool, r.args);
    return result ? { result, args: r.args } : undefined;
  }

  return { call, runAction, error, setError, busy: tool.isPending, canCall: bridge !== undefined };
}

export function ActionButton({
  action,
  locale,
  disabled,
  ariaLabel,
  onClick,
}: {
  action: ViewConfigRowAction;
  locale: MosaicLocale;
  disabled: boolean;
  ariaLabel?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="mosaic-action"
      disabled={disabled || action.disabled === true}
      aria-label={ariaLabel}
      onClick={onClick}
    >
      {pick(action.label, locale)}
    </button>
  );
}

export function ErrorAlert({ message }: { message: string | undefined }) {
  return message ? <div role="alert">{message}</div> : null;
}
