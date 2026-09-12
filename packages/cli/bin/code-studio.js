#!/usr/bin/env node

import { existsSync } from "node:fs";

// Repository commands evolve with the checkout; npm only distributes the launcher.
const runtime = new URL("./runtime.js", import.meta.url);
if (existsSync(runtime)) {
  await import(runtime.href);
} else {
  const { main } = await import("../bootstrap/launcher.js");
  main().catch((error) => {
    process.stderr.write(`code-studio: ${error.message}\n`);
    process.exitCode = 1;
  });
}
