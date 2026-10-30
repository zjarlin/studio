import { spawnSync } from "node:child_process";

export function runCommand(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    env: options.env,
    encoding: "utf8",
    stdio: options.capture ? "pipe" : "inherit",
  });

  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    // allowFailure：调用方把非零退出当作可判断的状态（例如探测 gitlink 是否存在），自己处理结果。
    if (options.allowFailure) {
      return result.stdout?.trim() ?? "";
    }
    const details = result.stderr?.trim();
    const suffix = details ? `: ${details}` : "";
    throw new Error(`${command} ${args.join(" ")} failed${suffix}`);
  }
  return result.stdout?.trim() ?? "";
}
