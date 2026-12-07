/**
 * 可选的自启动入口：`bun run backend/server.ts`。
 *
 * 只有这个文件读环境变量（库本体不读）。宿主已有 HTTP 服务时不要用它，
 * 直接把 `createOnlineCoding().handle` 挂到自己的路由上即可。
 */
import { createOnlineCoding } from './index.ts'

const port = Number(process.env.PORT ?? 3210)
const dataDir = process.env.ONLINE_CODING_DATA_DIR ?? './.online-coding'
const dbPath = process.env.ONLINE_CODING_DB ?? './.online-coding/platform.sqlite'

const coding = createOnlineCoding({ dbPath, dataDir })
await coding.restore()

const server = Bun.serve({ port, fetch: coding.handle })
console.log(`online-coding listening on ${server.url}`)

const shutdown = async (): Promise<void> => {
  await coding.close()
  server.stop(true)
  process.exit(0)
}
process.on('SIGINT', () => void shutdown())
process.on('SIGTERM', () => void shutdown())
