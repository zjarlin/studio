// 采集切换编排：默认只演练；--yes 才停旧容器、试连并启用采集，失败自动回滚。
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'

interface CommandResult {
  code: number | null
  stdout: string
  stderr: string
}

interface CollectorConfig {
  device: string
  points: unknown[]
  enabled?: boolean
  status?: { ok?: boolean }
}

interface LegacyWorker {
  pid: string
  command: string
}

function runCommand(command: string, args: string[], env: Record<string, string | undefined> = process.env): Promise<CommandResult> {
  const { promise, resolve, reject } = Promise.withResolvers<CommandResult>()
  const child = spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
  let stdout = ''
  let stderr = ''
  child.stdout.setEncoding('utf8')
  child.stderr.setEncoding('utf8')
  child.stdout.on('data', (chunk: string) => {
    stdout += chunk
  })
  child.stderr.on('data', (chunk: string) => {
    stderr += chunk
  })
  child.on('error', reject)
  child.on('close', code => resolve({ code, stdout, stderr }))
  return promise
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

const base = (process.env.STD_STUDIO_URL ?? '').replace(/\/$/, '')
const password = process.env.STD_STUDIO_PASSWORD
const tenant = process.env.CUTOVER_TENANT ?? 'beibo'
const oldContainers = [...new Set((process.env.CUTOVER_OLD_CONTAINERS ?? process.env.CUTOVER_OLD_CONTAINER ?? '')
  .split(',').map(value => value.trim()).filter(Boolean))]
const execute = process.argv.includes('--yes')
if (!base || !password) {
  console.error('请配置 STD_STUDIO_URL 与 STD_STUDIO_PASSWORD')
  process.exit(2)
}
if (!oldContainers.length) {
  console.error('请配置 CUTOVER_OLD_CONTAINERS（逗号分隔全部旧采集容器）')
  process.exit(2)
}
const origin = new URL(base).origin
const docker = (args: string[]) => runCommand('docker', args)
const step = (text: string) => console.log(`[${new Date().toISOString()}] ${text}`)

/**
 * 容器之外仍可能有一个旧版采集 worker 持有 PostgreSQL 选主锁。
 * 只停容器无法完成接管，因此执行模式下先把这类进程明确报出来。
 * 这里按运行特征识别，不绑定具体项目目录或应用名。
 */
async function localLegacyWorkers(): Promise<LegacyWorker[]> {
  if (process.platform !== 'linux') return []
  const listed = await runCommand('ps', ['-eo', 'pid=,args='])
  if (listed.code !== 0) return []
  const workers: LegacyWorker[] = []
  for (const line of listed.stdout.split('\n')) {
    const match = /^\s*(\d+)\s+(.+)$/.exec(line)
    if (!match || !/\b(?:bun|node)\b.*\bsrc\/worker\.ts(?:\s|$)/.test(match[2])) continue
    const pid = match[1]
    let enabled = false
    try {
      const environ = await readFile(`/proc/${pid}/environ`, 'utf8')
      enabled = environ.split('\0').includes('IOT_WORKER_ENABLED=true')
    } catch { /* 进程可能刚好退出，按未发现处理 */ }
    if (enabled) workers.push({ pid, command: match[2] })
  }
  return workers
}

async function api(path: string, init: RequestInit = {}) {
  const response = await fetch(base + path, {
    ...init,
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
    signal: AbortSignal.timeout(120000),
  })
  const body = await response.json().catch(() => null)
  if (!response.ok) throw Error(body?.message ?? body?.msg ?? `HTTP ${response.status}`)
  return body
}

async function login() {
  const response = await fetch(base + '/api/login', { method: 'POST', headers: { origin }, body: password })
  if (!response.ok) throw Error(`登录失败：HTTP ${response.status}`)
  const cookie = response.headers.get('set-cookie')?.split(';')[0]
  if (!cookie) throw Error('登录未返回会话')
  return cookie
}

async function parity() {
  const result = await runCommand(process.execPath, ['scripts/check-parity.mjs'], {
    ...process.env,
    STD_STUDIO_URL: base,
    STD_STUDIO_PASSWORD: password,
  })
  if (result.code !== 0) throw Error('就绪检查未通过：\n' + result.stdout.slice(-2000))
  console.log(result.stdout.trim().split('\n').slice(-2).join('\n'))
}

async function collector(cookie: string): Promise<CollectorConfig[]> {
  return api('/api/plugins/iot/collector/list', { headers: { cookie } })
}

async function toggle(cookie: string, device: string, enabled: boolean) {
  return api('/api/plugins/iot/collector/toggle', {
    method: 'POST',
    headers: { origin, cookie },
    body: JSON.stringify({ device, enabled }),
  })
}

async function main() {
  const cookie = await login()
  await api('/api/session/tenant', { method: 'POST', headers: { origin, cookie }, body: JSON.stringify({ tenant }) })
  step(`管理员登录成功，已切换到租户 ${tenant}`)
  await parity()
  const configs = await collector(cookie)
  if (!Array.isArray(configs) || !configs.length) throw Error('没有采集配置，无法切换')
  step(`发现 ${configs.length} 台设备，共 ${configs.reduce((sum, item) => sum + item.points.length, 0)} 个点位`)
  const workers = await localLegacyWorkers()
  if (workers.length) {
    const detail = workers.map(worker => `PID ${worker.pid}: ${worker.command}`).join('\n')
    throw Error(`检测到容器外仍在运行的旧采集 worker，请先停止或迁移后再切换：\n${detail}`)
  }
  const plan = { tenant, oldContainers, devices: configs.map(item => item.device), execute }
  if (!execute) {
    console.log(JSON.stringify({ mode: '演练', plan, note: '未做任何变更；确认后加 --yes 执行' }, null, 1))
    return
  }
  step('备份底座数据库')
  const backup = await runCommand(process.execPath, ['scripts/db-backup.ts'])
  if (backup.code !== 0) throw Error('备份失败：' + backup.stderr)
  console.log(backup.stdout.trim())
  step(`停止旧采集容器 ${oldContainers.join(', ')}`)
  const stopped = await docker(['stop', ...oldContainers])
  if (stopped.code !== 0) throw Error('停止旧采集容器失败：' + stopped.stderr)
  const enabled: string[] = []
  try {
    for (const item of configs) {
      let probe: { ok?: boolean; message?: string; latencyMs?: number } | undefined
      for (let attempt = 0; attempt < 5; attempt++) {
        probe = await api('/api/plugins/iot/collector/probe', {
          method: 'POST',
          headers: { origin, cookie },
          body: JSON.stringify({ device: item.device }),
        })
        if (probe?.ok) break
        await sleep(2000)
      }
      if (!probe?.ok) throw Error(`设备 ${item.device} 试连失败：${probe?.message ?? '未知错误'}`)
      step(`设备 ${item.device} 试连成功（${probe.latencyMs} ms）`)
    }
    for (const item of configs) {
      await toggle(cookie, item.device, true)
      enabled.push(item.device)
      step(`已启用设备 ${item.device}`)
    }
    const deadline = Date.now() + 30000
    let ok = false
    while (Date.now() < deadline) {
      const rows = await collector(cookie)
      if (rows.every(row => row.enabled && row.status?.ok)) {
        ok = true
        break
      }
      await sleep(2000)
    }
    if (!ok) throw Error('启用后 30 秒内没有收到全部设备的成功采集')
    step('采集切换成功：所有设备最近一次采集均成功')
    console.log(JSON.stringify({ mode: '已切换', tenant, devices: configs.map(item => item.device), oldContainers, oldContainersStopped: true }))
  } catch (error) {
    step(`切换失败，开始回滚：${error instanceof Error ? error.message : String(error)}`)
    for (const device of enabled) await toggle(cookie, device, false).catch(() => undefined)
    await docker(['start', ...oldContainers])
    throw error
  }
}

try {
  await main()
} catch (error) {
  console.error('切换中止：', error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
