import type { Meta, StoryObj } from "@storybook/react";
import React, { useState } from "react";
import { z } from "zod";
import type { ToolCallResult } from "../../host/call-tool.js";
import type { ViewToolsAppLike } from "../../host/view-tools.js";
import { useViewTool } from "../../runtimes/react/host/use-view-tool.js";

// ── Demo ──────────────────────────────────────────────────────────────────────

/** Declared once, outside the component: the schema is read when the tool registers. */
const AddTaskInput = z.object({
  title: z.string().min(1).describe("Task title / Titre de la tâche"),
  done: z.boolean().default(false),
});

type Task = z.output<typeof AddTaskInput>;

type Handler = (params: unknown, extra: unknown) => Promise<unknown>;

/** Stands in for the ext-apps `App`, connected: the host side is driven by the buttons below. */
function useFakeApp() {
  const [notices, setNotices] = useState(0);
  const [app] = useState<ViewToolsAppLike>(() => ({
    onlisttools: undefined,
    oncalltool: undefined,
    getHostCapabilities: () => ({}),
    getHostContext: () => ({ locale: "en" }),
    sendToolListChanged: async () => {
      setNotices((n) => n + 1);
    },
  }));
  return { app, notices };
}

function TaskPanel({ app }: { app: ViewToolsAppLike }) {
  const [tasks, setTasks] = useState<Task[]>([]);
  useViewTool(app, {
    name: "tasks_add",
    title: { en: "Add task", fr: "Ajouter une tâche" },
    description: {
      en: "Add a task to the open list.",
      fr: "Ajoute une tâche à la liste ouverte.",
    },
    inputSchema: AddTaskInput,
    handler: (input) => {
      setTasks((list) => [...list, input]);
      return `Added "${input.title}".`;
    },
  });
  return (
    <ul>
      {tasks.map((t, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: append-only demo list
        <li key={i}>
          {t.done ? "[x]" : "[ ]"} {t.title}
        </li>
      ))}
    </ul>
  );
}

/** A view that registers `tasks_add` while the panel is shown; the buttons play the assistant. */
function ViewToolDemo() {
  const { app, notices } = useFakeApp();
  const [open, setOpen] = useState(true);
  const [out, setOut] = useState<unknown>(undefined);
  const host = async (slot: "onlisttools" | "oncalltool", params: unknown) => {
    const handler = app[slot] as Handler | undefined;
    setOut(handler ? await handler(params, {}) : "no handler: the registry is not installed");
  };
  return (
    <div>
      <button type="button" className="mosaic-action" onClick={() => setOpen((o) => !o)}>
        {open ? "Close the panel (unregisters)" : "Open the panel (registers)"}
      </button>
      {open ? <TaskPanel app={app} /> : null}
      <h2>Assistant</h2>
      <button type="button" className="mosaic-action" onClick={() => host("onlisttools", {})}>
        tools/list
      </button>
      <button
        type="button"
        className="mosaic-action"
        onClick={() =>
          host("oncalltool", { name: "tasks_add", arguments: { title: "Review the PR" } })
        }
      >
        tools/call (valid)
      </button>
      <button
        type="button"
        className="mosaic-action"
        onClick={() => host("oncalltool", { name: "tasks_add", arguments: { title: 42 } })}
      >
        tools/call (invalid)
      </button>
      <p>list_changed notifications: {notices}</p>
      <pre>{out === undefined ? "" : JSON.stringify(out as ToolCallResult, null, 2)}</pre>
    </div>
  );
}

const meta: Meta<typeof ViewToolDemo> = {
  title: "Host/useViewTool",
  component: ViewToolDemo,
  parameters: {
    docs: {
      description: {
        component:
          "`useViewTool(app, tool)` from `@vantageos/mosaic/react/host` (or `/preact/host`): the view registers a tool while it is mounted; the host lists it with the JSON schema of its Zod input and calls it; the input is validated before the handler runs (an invalid input is an `isError` result); unmounting removes the tool and the host is notified.",
      },
    },
  },
};
export default meta;

type Story = StoryObj<typeof ViewToolDemo>;

/** List, call with valid then invalid arguments, close the panel and list again. */
export const Default: Story = {};
