// 从真实 CLI 输出生成临时宿主并构建，避免模板只在源码断言中通过。
//
// 瓶颈不在构建而在 `npm install`：模板依赖全是 file: 链接，但 npm 每次仍要从 registry
// 解析 400+ 个包并逐项回源校验（实测单次 42~118 秒，直接决定本步耗时）。
// 宿主文件内容由模板与 workspace 相对路径完全决定，因此按「生成内容的哈希」缓存一份
// node_modules：命中就跳过安装。file: 依赖是指向 studio 源码的相对链接，源码改动无需重装。
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { frontendFiles, resolveFrontendConfig } from '../src/frontend.js'

const studio = fileURLToPath(new URL('../../../../', import.meta.url))

// 缓存放在系统临时目录而不是工作区：工作区每轮 `git clean -dff` 会清掉未跟踪目录。
// 可用 PAGE_HOST_CACHE_DIR 改位置；设为空串或 off 可禁用缓存。
const cacheSetting = process.env.PAGE_HOST_CACHE_DIR ?? path.join(tmpdir(), 'page-anchor-host-cache')
const cacheEnabled = cacheSetting !== '' && cacheSetting !== 'off'
const cacheRoot = path.join(cacheSetting, 'hosts')
const cacheKeep = 3

// 生成文件的路径只依赖「宿主目录内部结构」，与目录本身位置无关：
// 用同一个占位根生成一次，既用于哈希，也用于按目标目录重写路径。
const LOGICAL_ROOT = path.join(tmpdir(), 'page-anchor-host')
const files = frontendFiles(LOGICAL_ROOT, 'example', resolveFrontendConfig(LOGICAL_ROOT), undefined, [], LOGICAL_ROOT)

function fingerprint(entries) {
  const hash = createHash('sha256')
  for (const file of [...entries.keys()].sort()) {
    hash.update(path.relative(LOGICAL_ROOT, file).split(path.sep).join('/'))
    hash.update('\0')
    hash.update(entries.get(file))
    hash.update('\0')
  }
  return hash.digest('hex').slice(0, 16)
}

function materialize(directory, entries) {
  mkdirSync(directory, { recursive: true })
  const link = path.join(directory, 'studio')
  rmSync(link, { force: true })
  symlinkSync(studio, link, 'dir')
  for (const [file, content] of entries) {
    const relative = path.relative(LOGICAL_ROOT, file)
    const target = path.join(directory, relative)
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, content)
  }
}

// 只保留最近使用的几份宿主，避免缓存随依赖变更无限增长。
function pruneCache(keepKey) {
  const entries = []
  for (const name of readdirSync(cacheRoot)) {
    if (name.startsWith('.') || name === keepKey) continue
    try {
      entries.push({ name, mtimeMs: statSync(path.join(cacheRoot, name)).mtimeMs })
    } catch {
      // 并发构建可能刚好清掉同一个目录，忽略。
    }
  }
  entries.sort((left, right) => right.mtimeMs - left.mtimeMs)
  for (const entry of entries.slice(cacheKeep - 1)) {
    rmSync(path.join(cacheRoot, entry.name), { recursive: true, force: true })
  }
}

const key = fingerprint(files)
let workspace = path.join(tmpdir(), `page-anchor-host-${process.pid}`)
let reused = false
try {
  if (cacheEnabled) {
    mkdirSync(cacheRoot, { recursive: true })
    workspace = path.join(cacheRoot, key)
    reused = existsSync(path.join(workspace, 'ui', 'node_modules'))
    if (reused) {
      const now = new Date()
      utimesSync(workspace, now, now)
      console.log(`[verify-page-host] 复用宿主依赖缓存 ${key}，跳过 npm install`)
    }
  }
  if (!reused) {
    materialize(workspace, files)
  }
  const options = { cwd: path.join(workspace, 'ui'), stdio: 'inherit', env: { ...process.env, CI: 'true' } }
  if (!reused) {
    execFileSync('npm', ['install', '--prefer-online', '--ignore-scripts', '--no-audit', '--no-fund'], options)
    if (cacheEnabled) {
      console.log(`[verify-page-host] 宿主依赖已装入缓存 ${key}，后续同清单构建跳过安装`)
    }
  }
  execFileSync('npm', ['run', 'build'], options)
} finally {
  // 只有「没进缓存」的临时宿主需要删；缓存目录保留，交由 pruneCache 轮转。
  if (!cacheEnabled || !workspace.startsWith(cacheRoot)) {
    rmSync(workspace, { recursive: true, force: true })
  } else if (cacheEnabled) {
    try {
      pruneCache(path.basename(workspace))
    } catch (error) {
      console.warn(`[verify-page-host] 缓存清理跳过：${error.message}`)
    }
  }
}
