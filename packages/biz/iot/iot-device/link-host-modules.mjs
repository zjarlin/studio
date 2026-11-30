#!/usr/bin/env node
/**
 * 给 Preview.js 准备本包的 node_modules（只建软链，不安装、不写 lockfile）。
 *
 * 为什么需要：Preview.js 判定「工程根」的方式是「离目标 .vue 最近的 package.json」，
 * 那就是本包（@zjarlin/iot-device-ui）。紧接着它要用 require.resolve('vue', {paths:[根]})
 * 判断工程是不是 Vue 3 —— 这一步发生在**读取 preview.config.ts 之前**，所以补不进配置里。
 * 本包按仓库约定只声明 peerDependencies、不装 node_modules，于是注定判不出来，
 * 扩展只会弹 “No compatible workspace detected”。
 *
 * 做法：把 ui/node_modules 的顶层条目逐条软链到本包的 node_modules 里
 *（同一份 vue / element-plus / echarts，顺带保证单实例）。
 * 不能直接把整个 ui/node_modules 软链过来，原因有两个：
 *   1. ui/node_modules/@zjarlin/iot-device-ui 指回本包 —— 软链套软链形成环，文件观察器报 ELOOP；
 *   2. 一旦宿主里有自指软链（`@zjarlin/x -> @zjarlin/x` 这种），逐条链也会把环一起带进来。
 * 所以这里对每个条目先 realpath 解一层：解不开（ELOOP）就直接跳过并告警。
 *
 * 产出的 node_modules 已被 .gitignore 忽略。
 *
 * 何时跑：clone 后、或 ui/node_modules 有增减之后。幂等，可重复执行。
 *   node studio/packages/biz/iot/iot-device/link-host-modules.mjs
 */
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync
} from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const hostNodeModules = resolve(packageRoot, '../../../../ui/node_modules')
const localNodeModules = resolve(packageRoot, 'node_modules')

const SKIP_TOP_LEVEL = new Set(['.bin', '.package-lock.json', '.modules.yaml', '.pnpm', '.cache'])
const SKIP_SCOPED = new Map([['@zjarlin', new Set(['iot-device-ui'])]])
const SKIP_ANY_DEPTH = new Set(['iot-device-ui'])
// Preview.js 与 Vite 会在本包目录里写缓存，别把它们当依赖链回来。
const SKIP_CACHE = /^\.(vite|previewjs|vite-temp)$/

const broken = []

/**
 * 解一层 realpath。宿主里如果存在自指软链（`a -> a`）或环，这里会抛 ELOOP，
 * 那就记下来跳过 —— 把环链进本包只会让预览的文件观察器崩掉。
 */
function resolveSource(source) {
  try {
    return realpathSync(source)
  } catch (error) {
    broken.push(`${source}（${error.code ?? error.message}）`)
    return undefined
  }
}

if (!existsSync(hostNodeModules)) {
  console.error(`[link-host-modules] 宿主依赖不存在：${hostNodeModules}`)
  console.error('先在仓库根 bun install（构建机上），再回来执行本脚本。')
  process.exit(1)
}

if (existsSync(localNodeModules) && !lstatSync(localNodeModules).isDirectory()) {
  // 旧版本脚本建的是整目录软链，直接换掉。
  rmSync(localNodeModules, { force: true })
}

/** 逐条镜像：普通包软链到 realpath，scope 目录下再逐条链。 */
function linkInto(targetDir, sourceDir, skip) {
  for (const entry of readdirSync(sourceDir, { withFileTypes: true })) {
    const name = entry.name
    if (SKIP_TOP_LEVEL.has(name) || SKIP_CACHE.test(name)) continue
    if (skip?.has(name) || SKIP_ANY_DEPTH.has(name)) continue
    const source = resolve(sourceDir, name)
    const target = resolve(targetDir, name)
    if (existsSync(target)) continue
    const real = resolveSource(source)
    if (!real) continue
    if (entry.isDirectory() && name.startsWith('@')) {
      mkdirSync(target, { recursive: true })
      linkInto(target, real, SKIP_SCOPED.get(name))
      continue
    }
    symlinkSync(real, target, 'dir')
  }
}

mkdirSync(localNodeModules, { recursive: true })
linkInto(localNodeModules, hostNodeModules)

const vueLink = resolve(localNodeModules, 'vue')
if (!existsSync(vueLink)) {
  console.error('[link-host-modules] 没链到 vue，Preview.js 仍然认不出本工程。')
  process.exit(1)
}
console.log(
  `[link-host-modules] 已就绪：${localNodeModules}（逐项软链自 ${hostNodeModules}，vue -> ${readlinkSync(vueLink)}）`
)
if (broken.length > 0) {
  console.warn(`[link-host-modules] 跳过 ${broken.length} 个解不开的条目（宿主里是坏软链，需 bun install 修复）：`)
  for (const item of broken) console.warn(`  - ${item}`)
}
