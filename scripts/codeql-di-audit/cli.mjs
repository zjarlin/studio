#!/usr/bin/env node
// DI 贡献点审计：用 CodeQL 找「已经能用容器，却还手写一张注册表 + 自己的 getAll」。
//
// 用法（在应用仓库根）：
//   node studio/scripts/codeql-di-audit/cli.mjs [appRoot] [--keep-db]
//
// 需要 `codeql` 在 PATH 上（`codeql version` 能跑）。没装时给出安装提示并退出 2 ——
// 这不是失败，而是「本机没这个工具」。
//
// 为什么是独立脚本而不是每轮 CI 门禁：建库（javascript-typescript）在本仓要 1~2 分钟，
// 装不下 `bun run test`。它属于「重构前后各跑一次」的审计工具，判据固定、结果可比。
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { hostRootFrom, studioRel } from '../lib/packages.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const keepDb = args.includes('--keep-db')
const appRoot = resolve(args.find((arg) => !arg.startsWith('--')) ?? hostRootFrom(import.meta.url))
const queryDir = join(here, 'queries')

/** 每条查询：文件、一句话说明、以及「命中说明什么」。 */
const QUERIES = [
  {
    file: 'HandRolledRegistry.ql',
    what: '手写注册表模块（表 + register + 读全量 + subscribe）',
    hint: '改成抽象类 token + ctx.di.contribute() + useAll()；订阅由容器变更通知取代'
  },
  {
    file: 'HandwrittenGetAll.ql',
    what: '手写的 getAll（实现没有转调容器）',
    hint: '消费侧一律 useAll(token)；不要自建第二个读入口'
  },
  {
    file: 'BindInLoop.ql',
    what: '循环里 bindInstance（替换语义 → getAll 只剩最后一条）',
    hint: '多实现目录用 contribute() 追加；单值端口不要放进循环'
  },
  {
    file: 'SameTokenAcrossFiles.ql',
    what: '同一 token 被多个文件 bindInstance（跨文件互相覆盖）',
    hint: '确认是「覆盖」（单值端口，合法）还是「追加」（该用 contribute()）'
  }
]

function fail(message, code = 1) {
  console.error(`[codeql-di-audit] ${message}`)
  process.exit(code)
}

const version = spawnSync('codeql', ['version'], { encoding: 'utf8' })
if (version.status !== 0) {
  console.error('[codeql-di-audit] 需要 CodeQL CLI：`codeql version` 跑不通。')
  console.error('  安装：brew install --cask codeql   （或从 https://github.com/github/codeql-cli-binaries 取二进制）')
  process.exit(2)
}
if (!existsSync(resolve(appRoot, studioRel(appRoot, 'packages')))) {
  fail(`不是应用仓库根（缺少 studio/packages 或 packages）：${appRoot}`, 2)
}

const dbDir = mkdtempSync(join(tmpdir(), 'codeql-di-audit-'))
const bqrsDir = mkdtempSync(join(tmpdir(), 'codeql-di-audit-out-'))
const cleanup = () => {
  if (!keepDb) rmSync(dbDir, { recursive: true, force: true })
  rmSync(bqrsDir, { recursive: true, force: true })
}

function run(command, commandArgs) {
  const result = spawnSync(command, commandArgs, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (result.status !== 0) {
    process.stderr.write(result.stdout ?? '')
    process.stderr.write(result.stderr ?? '')
    cleanup()
    fail(`命令失败：codeql ${commandArgs.join(' ')}`)
  }
  return result.stdout ?? ''
}

try {
  console.log(`[codeql-di-audit] 建库（javascript-typescript）：${appRoot}`)
  run('codeql', [
    'database', 'create', dbDir,
    '--source-root', appRoot,
    '--language=javascript-typescript',
    '--threads=4'
  ])

  let total = 0
  for (const query of QUERIES) {
    const bqrs = join(bqrsDir, `${query.file}.bqrs`)
    run('codeql', ['query', 'run', `--database=${dbDir}`, `--output=${bqrs}`, join(queryDir, query.file)])
    const rows = run('codeql', ['bqrs', 'decode', '--format=csv', bqrs])
      .split('\n')
      // 第一行是表头；空行丢掉。
      .slice(1)
      .filter((line) => line.trim() !== '')
    total += rows.length
    if (rows.length === 0) {
      console.log(`  ✓ ${query.what}：无`)
      continue
    }
    console.error(`  ✗ ${query.what}：${rows.length} 处`)
    for (const row of rows) console.error(`      ${row}`)
    console.error(`      → ${query.hint}`)
  }

  if (total > 0) {
    console.error(`\n[codeql-di-audit] 共 ${total} 处待处理；判据与正解见 queries/README.md。`)
    cleanup()
    process.exit(1)
  }
  console.log('[codeql-di-audit] 通过：贡献点目录只有容器一张表。')
} finally {
  cleanup()
}
