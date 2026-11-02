// 生成「只含本包、可直接被 git 依赖安装」的快照分支提交。
//
// 为什么要它：宿主用 `github:zjarlin/code-studio#<sha>&path:/packages/permission-meta`
// 安装时，包是从 node_modules 里加载的——Node 的类型剥离不支持 node_modules 下的 .ts，
// 所以快照分支必须带编译好的 dist，并且 exports 指向 dist。
//
// 单一来源仍是本目录的 package.json / src：快照里的 package.json 由脚本派生，
// 不手写第二份；每次发版重跑一次即可。
//
// 用法：node scripts/snapshot-branch.mjs [--push <remote>]
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const repoDir = execFileSync('git', ['-C', packageDir, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
const sourceRevision = execFileSync('git', ['-C', repoDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()

const run = (command, args, options = {}) =>
  execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options })

// 1) 先编译：dist 是快照的交付物，不进源码仓库
run(execFileSync('which', ['pnpm'], { encoding: 'utf8' }).trim(), ['build'], { cwd: packageDir, stdio: 'inherit' })

// 2) 派生快照用的 package.json：exports/files 指向 dist
const manifest = JSON.parse(readFileSync(path.join(packageDir, 'package.json'), 'utf8'))
const snapshot = {
  ...manifest,
  files: ['dist', 'volar.d.ts', 'README.md', 'AGENTS.md'],
  exports: {
    '.': { types: './dist/index.d.ts', import: './dist/index.js' },
    './vite': { types: './dist/vite.d.ts', import: './dist/vite.js' },
    './meta': { types: './dist/meta.d.ts', import: './dist/meta.js' },
    './runtime': { types: './dist/runtime.d.ts', import: './dist/runtime.js' },
    './volar': { types: './volar.d.ts' },
  },
}
// 快照里不需要开发脚本与开发依赖：消费方不会再构建它
delete snapshot.scripts
delete snapshot.devDependencies

// 3) 组装一棵干净的工作树（等价 git archive 的快照内容）
const workTree = mkdtempSync(path.join(tmpdir(), 'permission-meta-snapshot-'))
const stage = path.join(workTree, 'packages/permission-meta')
mkdirSync(stage, { recursive: true })
// 只剔除不会进快照的开发侧产物；dist 必须带（消费方直接加载它）。
const skip = new Set(['node_modules', 'pnpm-lock.yaml', 'meta-tree.json'])
const filter = (source) => {
  const base = path.basename(source)
  // examples/dist 是示例构建产物，不进快照；包自身的 dist 必须留着。
  if (path.relative(packageDir, source).startsWith(`examples${path.sep}dist`)) return false
  return !skip.has(base)
}
for (const entry of ['src', 'dist', 'test', 'examples', 'README.md', 'AGENTS.md', 'volar.d.ts', 'tsconfig.json', 'vitest.config.ts', 'tsconfig.build.json', 'scripts']) {
  cpSync(path.join(packageDir, entry), path.join(stage, entry), { recursive: true, filter })
}
writeFileSync(path.join(stage, 'package.json'), `${JSON.stringify(snapshot, null, 2)}\n`)

// 4) 用临时 index 写一棵树并提交（不动当前分支、不动工作区）
// index 放在工作树之外：否则 `git add -A .` 会把 index 自己也提交进去。
const index = path.join(tmpdir(), `permission-meta-index-${process.pid}`)
const env = { ...process.env, GIT_DIR: path.join(repoDir, '.git'), GIT_WORK_TREE: workTree, GIT_INDEX_FILE: index }
run('git', ['read-tree', '--empty'], { env })
run('git', ['add', '-A', '.'], { env })
const tree = run('git', ['write-tree'], { env }).trim()
const message = [
  `chore(permission-meta): 源码快照 v${manifest.version}（git 依赖用，含 dist）`,
  '',
  '完整源码在私有仓库 zjarlin/code-studio；此分支只含可安装的这个前端包。',
  `Source: ${sourceRevision}`,
]
const commit = run(
  'git',
  ['-c', 'user.name=zjarlin', '-c', 'user.email=zjarlin@addzero.site', 'commit-tree', tree, '-m', message.join('\n')],
  { env },
).trim()

const push = process.argv.indexOf('--push')
const remotes = push === -1 ? [] : process.argv.slice(push + 1)
const branch = `packages/${path.basename(packageDir)}`
for (const remote of remotes) {
  run('git', ['push', '-f', remote, `${commit}:refs/heads/${branch}`], { cwd: repoDir, stdio: 'inherit' })
}
console.log(JSON.stringify({ commit, branch, sourceRevision, pushed: remotes }, null, 2))
