import { fileURLToPath } from "node:url";
import type { StorybookConfig } from "@storybook/react-vite";

// `@vantageos/mosaic-tokens` resolves to its built `dist/`, which a Storybook-only build (the
// Vercel preview) never produces. Point the package's JS entry at its source instead; the CSS
// subpaths (`/css`, `/theme.css`, ...) already resolve to `src/` through the package exports,
// so only the bare specifier is aliased.
const tokensEntry = fileURLToPath(new URL("../../mosaic-tokens/src/index.ts", import.meta.url));

const config: StorybookConfig = {
  stories: ["../src/components/**/*.stories.@(ts|tsx)"],
  addons: ["@storybook/addon-vitest"],
  framework: {
    name: "@storybook/react-vite",
    options: {},
  },
  viteFinal: async (viteConfig) => {
    const existing = viteConfig.resolve?.alias;
    const aliases = Array.isArray(existing)
      ? existing
      : Object.entries(existing ?? {}).map(([find, replacement]) => ({ find, replacement }));
    viteConfig.resolve = {
      ...viteConfig.resolve,
      alias: [{ find: /^@vantageos\/mosaic-tokens$/, replacement: tokensEntry }, ...aliases],
    };
    return viteConfig;
  },
};

export default config;
