import { fileURLToPath } from "node:url";
import { build } from "esbuild";

await build({
  entryPoints: [fileURLToPath(new URL("./src/sdk/index.ts", import.meta.url))],
  outfile: fileURLToPath(new URL("./dist/statesync.js", import.meta.url)),
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2019",
  alias: { "@statesync/shared": fileURLToPath(new URL("../../packages/shared/src/sensitive.ts", import.meta.url)) },
  legalComments: "none",
});
