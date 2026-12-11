import type { MigrationRuntime } from './types.ts'

/** CLI 只支持的子命令。 */
export type MigrationCliCommand = 'migrate' | 'status'

/** `runMigrationCli` 的宿主适配点。 */
export interface MigrationCliOptions {
  /**
   * 用法文案。宿主可以带上自己的脚本路径；包不假设入口叫 `cli.ts`。
   */
  readonly usage?: string
  /**
   * 输出落点。默认写 `process.stdout`，测试或嵌入场景可替换。
   */
  readonly write?: (value: string) => void
}

const DEFAULT_USAGE = '用法：<migrate|status>'

/**
 * 解析 CLI 参数。
 *
 * 只接受恰好一个子命令：多给参数按用法错误处理，避免 `migrate --force`
 * 这类写法被静默忽略后仍然改了库。
 */
export function parseMigrationCliCommand(
  args: readonly string[],
  usage: string = DEFAULT_USAGE,
): MigrationCliCommand {
  if (args.length !== 1) {
    throw new Error(usage)
  }
  const command = args[0]
  if (command !== 'migrate' && command !== 'status') {
    throw new Error(usage)
  }
  return command
}

/**
 * 执行 `migrate` / `status` 并把结果以 JSON 写到输出。
 *
 * 迁移集、连接参数和环境变量都由调用方装配成 `MigrationRuntime` 后传入；
 * 本包不读 `process.env`、不决定入口路径，也不关心宿主脚本叫什么。
 */
export async function runMigrationCli(
  args: readonly string[],
  runtime: MigrationRuntime,
  options: MigrationCliOptions = {},
): Promise<void> {
  const command = parseMigrationCliCommand(args, options.usage)
  const result = command === 'migrate' ? await runtime.migrate() : await runtime.status()
  const write = options.write ?? ((value: string) => process.stdout.write(value))
  write(`${JSON.stringify(result, null, 2)}\n`)
}
