/**
 * The React modules the Preact entries reach through shared code, and the Preact module that
 * stands for each. Read by the Preact pass of tsup.config.ts for the code, and by
 * `preact-declarations.ts` for the types, so both name the same modules.
 */
export const REACT_TO_PREACT: Record<string, string> = {
  react: "preact/compat",
  "react-dom": "preact/compat",
  "react-dom/client": "preact/compat/client",
  "react/jsx-runtime": "preact/jsx-runtime",
  "react/jsx-dev-runtime": "preact/jsx-runtime",
};
