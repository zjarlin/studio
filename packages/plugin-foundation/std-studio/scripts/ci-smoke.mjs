import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import net from 'node:net'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const temp = mkdtempSync(path.join(tmpdir(), 'std-studio-ci-'))
const port = await new Promise((resolve, reject) => {
  const server = net.createServer()
  server.unref()
  server.once('error', reject)
  server.listen(0, '127.0.0.1', () => {
    const address = server.address()
    const selected = typeof address === 'object' && address ? address.port : 0
    server.close((error) => error ? reject(error) : resolve(selected))
  })
})

let logs = ''
const child = spawn(process.execPath, ['backend/server.ts'], {
  cwd: root,
  env: {
    ...process.env,
    ADMIN_PASSWORD: randomUUID().slice(0, 8),
    STD_DATABASE_URL: `sqlite:${path.join(temp, 'studio.sqlite')}`,
    STD_HTTP_PORT: String(port),
    STD_ANONYMOUS_TENANT: 'default',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
})
child.stdout?.on('data', chunk => { logs += chunk })
child.stderr?.on('data', chunk => { logs += chunk })

const base = `http://127.0.0.1:${port}`
let failure

try {
  let ready = false
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`底座提前退出：${child.exitCode}`)
    try {
      const response = await fetch(`${base}/health`, { signal: AbortSignal.timeout(5000) })
      if (response.ok) {
        ready = true
        break
      }
    } catch { /* 等待监听端口就绪 */ }
    await Bun.sleep(100)
  }
  if (!ready) throw new Error('底座在 10 秒内没有通过健康检查')

  const html = await (await fetch(`${base}/`)).text()
  const assets = [...new Set(Array.from(html.matchAll(/"(\/assets\/[^"]+)"/g), match => match[1]))]
  if (assets.length < 2) throw new Error('首页缺少 Vite 资源')
  for (const resource of ['/health', '/', ...assets, '/vue.js', '/cordis.js', '/cosmokit.js']) {
    const response = await fetch(`${base}${resource}`)
    if (!response.ok || (await response.arrayBuffer()).byteLength === 0) {
      throw new Error(`资源检查失败：${resource} (${response.status})`)
    }
  }
  console.log(JSON.stringify({ ok: true, port, assets: assets.length }))
} catch (error) {
  failure = error
} finally {
  if (child.exitCode === null) {
    child.kill('SIGTERM')
    await Promise.race([
      new Promise(resolve => child.once('exit', resolve)),
      Bun.sleep(2000),
    ])
    if (child.exitCode === null) child.kill('SIGKILL')
  }
  rmSync(temp, { recursive: true, force: true })
}

if (failure) {
  console.error(failure)
  if (logs !== '') console.error(logs)
  process.exit(1)
}
