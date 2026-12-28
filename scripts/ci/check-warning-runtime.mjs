import { assertWarningsVisible } from "./warning-policy.mjs";

// This also runs before pnpm install. Keep this entry point dependency-free.
assertWarningsVisible(["node", ...process.execArgv], process.env);
