const { spawn } = require("node:child_process");
const environment = { ...process.env };
delete environment.NODE_OPTIONS;
delete environment.ELECTRON_RUN_AS_NODE;
const child = spawn(require("electron"), [__dirname, ...process.argv.slice(2)], {
  env: environment, stdio: "inherit",
});
child.on("error", (error) => { console.error(error); process.exitCode = 1; });
child.on("exit", (code) => { process.exitCode = code ?? 1; });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
