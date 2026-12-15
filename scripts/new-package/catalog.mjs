#!/usr/bin/env node
// 依赖版本的单一真源：具名 `catalogs` 与清单字面量的一致性工具。
//
// 本仓统一写 `catalog:<组>`，根 `package.json` 只维护 `catalogs`：
//   * `frontend`：Vue、Element Plus、图表、编辑器和其它浏览器侧运行依赖；
//   * `backend`：数据库、HTTP、DI、校验和持久化运行依赖；
//   * `runtime`：前后端共用的框架运行时；
//   * `tooling`：TypeScript、Vite、测试和类型声明；
//   * `sdk`：插件 SDK；
//   * `peer`：插件与组件声明给宿主的兼容范围。
//
// 旧 `catalog` + `catalog:` 仍可读取，保证历史夹具与独立检出可校验；实际工作区与脚手架只写
// `catalogs.<组>` + `catalog:<组>`。
//
// 用法（在仓库根或 studio 根都行）：
//   node studio/scripts/new-package/catalog.mjs --check
//   node studio/scripts/new-package/catalog.mjs --emit
//   node studio/scripts/new-package/catalog.mjs --rewrite [--apply]
//
// 退出码：0 一致 / 1 有不一致 / 2 用法错误。
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']
const GROUP_ORDER = ['frontend', 'backend', 'runtime', 'tooling', 'sdk', 'peer']

const FRONTEND_NAMES = new Set([
  '@amap/amap-jsapi-loader',
  '@babel/standalone',
  '@element-plus/icons-vue',
  '@form-create/element-ui',
  '@mlightcad/libredwg-web',
  '@purge-icons/generated',
  '@smallwei/avue',
  '@vue/babel-plugin-jsx',
  '@vueuse/core',
  '@zjarlin/element-picker',
  '@zxcvbn-ts/core',
  'ag-grid-community',
  'ag-grid-vue3',
  'dayjs',
  'deep-chat',
  'dxf-parser',
  'echarts',
  'element-plus',
  'leafer-ui',
  'lodash-es',
  'markdown-it',
  'monaco-editor',
  'pinyin-pro',
  'sortablejs',
  'three',
  'vant',
  'vue',
  'vue-i18n',
  'vue-router',
  'vue-types'
])
const BACKEND_NAMES = new Set([
  '@elysiajs/eden',
  '@inversifyjs/binding-decorators',
  '@ts-grm/core',
  '@ts-grm/sql',
  'ajv',
  'assert',
  'better-sqlite3',
  'elysia',
  'fflate',
  'inversify',
  'jose',
  'pg',
  'reflect-metadata',
  'ts-grm-patches',
  'zod'
])
const RUNTIME_NAMES = new Set(['@deepseek-ai/cordis'])
const SDK_NAMES = new Set(['@zjarlin/plugin-sdk'])
const TOOLING_NAMES = new Set([
  '@types/better-sqlite3',
  '@types/bun',
  '@types/node',
  '@types/pg',
  '@typescript/native',
  'jsdom',
  'typescript',
  'vite',
  'vitest',
  'vue-tsc'
])

/**
 * 工作区根：往上找「含 bun.lock + package.json」的目录，取最外层的那一个。
 *
 * studio 自己也有 bun.lock，但宿主检出时依赖树与 catalogs 只认宿主根；
 * `.git` 是目录时作为仓库边界，`.git` 是 gitfile 时不截断 submodule/worktree。
 */
export function workspaceRootOf(start = HERE) {
  let fallback = null
  let nearestWorkspace = null
  let outermostWorkspace = null
  let bounded = false
  for (let dir = start; ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'bun.lock')) && existsSync(join(dir, 'package.json'))) {
      fallback = dir
      try {
        const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
        if (Array.isArray(manifest.workspaces)) {
          nearestWorkspace ??= dir
          outermostWorkspace = dir
        }
      } catch {
        // 清单损坏时由真正读取它的调用方报出更具体的错误。
      }
    }
    if (isDirectory(join(dir, '.git'))) {
      bounded = true
      break
    }
    if (dirname(dir) === dir) {
      break
    }
  }
  return (bounded ? outermostWorkspace : null) ?? nearestWorkspace ?? fallback
}

const isDirectory = (path) => {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/** 工作区根 package.json；catalog 只在这里生效。 */
export function catalogOf(root) {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const catalogs = manifest.catalogs ?? {}
  const catalog = exactGroupsOf(catalogs).reduce((all, [group]) => Object.assign(all, catalogs[group]), {})
  // 旧格式只用于兼容历史夹具；新格式会把它留空。
  Object.assign(catalog, manifest.catalog ?? {})
  return {
    manifest,
    catalogs,
    catalog,
    peer: catalogs.peer ?? {}
  }
}

/** `bun.lock` 的 `packages` 段：`"name": ["name@ver", …]` → name → ver。 */
export function resolvedOf(root) {
  const text = readFileSync(join(root, 'bun.lock'), 'utf8')
  const out = new Map()
  for (const match of text.matchAll(/^\s{4}"([^"]+)": \["([^"]+)"/gm)) {
    const ident = match[2]
    const at = ident.lastIndexOf('@')
    if (at <= 0) {
      continue
    }
    const version = ident.slice(at + 1)
    if (!/^\d/.test(version)) {
      continue
    }
    if (!out.has(match[1])) {
      out.set(match[1], version)
    }
  }
  return out
}

/** 工作区根 `workspaces` 的收录 / 排除模式。 */
export function workspacePatternsOf(root) {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  if (!Array.isArray(manifest.workspaces)) {
    return { include: null, exclude: [] }
  }
  const patterns = manifest.workspaces.filter((entry) => typeof entry === 'string')
  return {
    include: patterns.filter((entry) => !entry.startsWith('!')),
    exclude: patterns.filter((entry) => entry.startsWith('!')).map((entry) => entry.slice(1))
  }
}

/** 只实现本仓用到的段级通配：`*` 匹配一段，`**` 匹配任意段。 */
export function matchesWorkspacePattern(dir, pattern) {
  const dirs = dir.split('/').filter(Boolean)
  const parts = pattern.split('/').filter(Boolean)
  const walk = (index, part) => {
    if (part === parts.length) {
      return index === dirs.length
    }
    if (parts[part] === '**') {
      for (let next = index; next <= dirs.length; next += 1) {
        if (walk(next, part + 1)) {
          return true
        }
      }
      return false
    }
    if (index === dirs.length) {
      return false
    }
    if (parts[part] !== '*' && parts[part] !== dirs[index]) {
      return false
    }
    return walk(index + 1, part + 1)
  }
  return walk(0, 0)
}

/** 工作区实际收录的包清单；否定模式属于契约，不能只按目录位置判断。 */
export function workspaceMembersOf(root) {
  const out = []
  const { include, exclude } = workspacePatternsOf(root)
  const walk = (dir) => {
    if (!existsSync(dir)) {
      return
    }
    for (const entry of readdirSyncSafe(dir)) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!SKIP.has(entry.name)) {
          walk(full)
        }
        continue
      }
      if (entry.name !== 'package.json') {
        continue
      }
      const rel = relative(root, dirname(full)).split('\\').join('/')
      const included = include === null || include.some((pattern) => matchesWorkspacePattern(rel, pattern))
      const excluded = exclude.some((pattern) => matchesWorkspacePattern(rel, pattern))
      if (!included || excluded) {
        continue
      }
      out.push({ file: full, dir: dirname(full), manifest: JSON.parse(readFileSync(full, 'utf8')) })
    }
  }
  for (const base of ['ui', 'backend-ts', 'studio/packages', 'packages', 'plugins']) {
    walk(join(root, base))
  }
  return out.sort((left, right) => left.file.localeCompare(right.file))
}

/** 工作区里所有包清单（只含 workspaces 实际收录的目录）。 */
export function manifestsOf(root) {
  return workspaceMembersOf(root).map((member) => member.file)
}

const SKIP = new Set(['node_modules', 'dist', 'build', 'artifacts', 'target', 'coverage', 'proof', 'examples', 'opener'])
const readdirSyncSafe = (dir) => {
  try {
    return readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
}

function exactGroupsOf(catalogs) {
  return Object.entries(catalogs)
    .filter(([group, table]) => group !== 'peer' && table !== null && typeof table === 'object')
    .sort(([left], [right]) => groupOrder(left) - groupOrder(right) || left.localeCompare(right))
}

function groupOrder(group) {
  const index = GROUP_ORDER.indexOf(group)
  return index === -1 ? GROUP_ORDER.length : index
}

function exactIndexesOf(manifest) {
  const indexes = new Map()
  const add = (group, table) => {
    for (const [name, value] of Object.entries(table ?? {})) {
      if (!indexes.has(name)) {
        indexes.set(name, [])
      }
      indexes.get(name).push({ group, value })
    }
  }
  add('', manifest.catalog ?? {})
  for (const [group, table] of exactGroupsOf(manifest.catalogs ?? {})) {
    add(group, table)
  }
  return indexes
}

function tableOf(manifest, group) {
  return group === '' ? manifest.catalog ?? {} : manifest.catalogs?.[group]
}

function referenceGroup(spec) {
  if (typeof spec !== 'string' || !spec.startsWith('catalog:')) {
    return null
  }
  return spec.slice('catalog:'.length)
}

function referenceLabel(group) {
  return group === '' ? 'catalog' : `catalogs.${group}`
}

function referenceSpec(group) {
  return group === '' ? 'catalog:' : `catalog:${group}`
}

function classify(name, row) {
  if (SDK_NAMES.has(name)) {
    return 'sdk'
  }
  if (RUNTIME_NAMES.has(name)) {
    return 'runtime'
  }
  if (TOOLING_NAMES.has(name) || name.startsWith('@types/')) {
    return 'tooling'
  }
  if (BACKEND_NAMES.has(name)) {
    return 'backend'
  }
  if (FRONTEND_NAMES.has(name)) {
    return 'frontend'
  }
  if (row.fields.size === 1 && row.fields.has('devDependencies')) {
    return 'tooling'
  }
  return 'frontend'
}

/**
 * 逐条比对。返回 `{ problems, warnings, stats }`。
 *
 * problems 是必须修的引用缺失、内包误写与明确版本分歧；warnings 是还可运行但应收敛的
 * 字面量版本。统计按 `catalogs.<组>` 分开，避免同名包在 frontend 与 peer 中互相掩盖。
 */
export function check(root) {
  const { manifest, catalogs } = catalogOf(root)
  const exactIndexes = exactIndexesOf(manifest)
  const resolved = resolvedOf(root)
  const members = workspaceMembersOf(root)
  const internal = new Set(members.map((member) => member.manifest.name).filter(Boolean))
  const problems = []
  const warnings = []
  const used = new Set()
  const refsByGroup = {}
  let entries = 0
  let catalogUses = 0
  const loose = new Map()

  for (const [name, choices] of exactIndexes) {
    const groups = new Set(choices.map((choice) => choice.group))
    if (groups.size > 1) {
      problems.push(`根 package.json 的 ${name} 同时出现在 ${[...groups].map(referenceLabel).join(', ')}；依赖必须只归一个精确目录`)
    }
  }

  for (const { file, manifest: member } of members) {
    const rel = relative(root, file).split('\\').join('/')
    for (const field of FIELDS) {
      for (const [name, spec] of Object.entries(member[field] ?? {})) {
        if (typeof spec !== 'string') {
          continue
        }
        entries += 1
        const group = referenceGroup(spec)
        if (group !== null) {
          catalogUses += 1
          const table = tableOf(member.manifest ?? manifest, group)
          const label = referenceLabel(group)
          refsByGroup[group || 'catalog'] = (refsByGroup[group || 'catalog'] ?? 0) + 1
          used.add(`${group}\u0000${name}`)
          if (table === undefined) {
            problems.push(`${rel} ${field}["${name}"] = ${spec}，但根 package.json 没有 ${referenceLabel(group)}`)
          } else if (!Object.hasOwn(table, name)) {
            problems.push(`${rel} ${field}["${name}"] = ${spec}，但根 package.json 的 ${label} 没有这个条目`)
          }
          if (internal.has(name)) {
            problems.push(`${rel} ${field}["${name}"] = ${spec}：仓库内包必须写 workspace:*`)
          }
          continue
        }
        if (internal.has(name)) {
          if (!spec.startsWith('workspace:') && !spec.startsWith('file:')) {
            problems.push(`${rel} ${field}["${name}"] = ${spec}：仓库内包必须写 workspace:*`)
          }
          continue
        }

        const choices = exactIndexes.get(name) ?? []
        if (choices.length) {
          const actual = resolved.get(name)
          if (choices.some((choice) => choice.value === spec)) {
            continue
          }
          if (actual !== undefined && choices.some((choice) => satisfies(actual, spec))) {
            const labels = choices.map((choice) => `${referenceSpec(choice.group)}=${choice.value}`).join(' / ')
            warnings.push(`${rel} ${field}["${name}"] = ${spec}：可改写成 ${labels}，锁里解析成 ${actual}`)
          } else {
            const labels = choices.map((choice) => `${referenceSpec(choice.group)}=${choice.value}`).join(' / ')
            problems.push(`${rel} ${field}["${name}"] = ${spec}，目录值是 ${labels}，锁解析是 ${actual ?? '(无)'}`)
          }
          continue
        }

        if (!loose.has(name)) {
          loose.set(name, { count: 0, specs: new Map(), where: new Set() })
        }
        const row = loose.get(name)
        row.count += 1
        row.specs.set(spec, (row.specs.get(spec) ?? 0) + 1)
        row.where.add(rel)
      }
    }
  }

  const unused = []
  const groupCounts = {}
  const legacyNames = Object.keys(manifest.catalog ?? {}).filter((name) => !used.has(`\u0000${name}`))
  unused.push(...legacyNames.map((name) => `catalog:${name}`))
  if (Object.keys(manifest.catalog ?? {}).length) {
    groupCounts.catalog = Object.keys(manifest.catalog).length
  }
  const allTables = [['', manifest.catalog ?? {}], ...Object.entries(catalogs)]
  for (const [group, table] of allTables) {
    if (group === '') {
      continue
    }
    groupCounts[group] = Object.keys(table).length
    for (const name of Object.keys(table)) {
      if (!used.has(`${group}\u0000${name}`)) {
        unused.push(`${group}:${name}`)
      }
    }
  }

  const uncatalogued = [...loose.entries()]
    .map(([name, row]) => ({
      name,
      count: row.count,
      specs: [...row.specs.entries()].sort((left, right) => right[1] - left[1]).map(([spec, count]) => `${count}× ${spec}`),
      manifests: row.where.size
    }))
    .sort((left, right) => right.count - left.count)

  const unusedPeer = unused.filter((entry) => entry.startsWith('peer:')).map((entry) => entry.slice('peer:'.length))
  return {
    problems,
    warnings,
    stats: {
      manifests: members.length,
      entries,
      catalogUses,
      peerCatalogUses: refsByGroup.peer ?? 0,
      catalog: exactIndexes.size,
      peer: Object.keys(catalogs.peer ?? {}).length,
      groups: groupCounts,
      refsByGroup,
      unused,
      unusedPeer,
      internalUnused: unused.filter((entry) => internal.has(entry.split(':').at(-1))),
      uncatalogued
    }
  }
}

/** 从当前清单生成候选 catalogs；只收录至少被两份清单声明的外部包。 */
export function emit(root) {
  const resolved = resolvedOf(root)
  const { manifest, catalogs: existingCatalogs } = catalogOf(root)
  const existingGroups = new Map()
  for (const [group, table] of exactGroupsOf(existingCatalogs)) {
    for (const name of Object.keys(table)) {
      existingGroups.set(name, group)
    }
  }
  for (const name of Object.keys(manifest.catalog ?? {})) {
    existingGroups.set(name, '')
  }
  const members = workspaceMembersOf(root)
  const internal = new Set(members.map((member) => member.manifest.name).filter(Boolean))
  const deref = (name, spec) => {
    const group = referenceGroup(spec)
    if (group === null) {
      return spec
    }
    return tableOf(manifest, group)?.[name] ?? spec
  }
  const counts = new Map()
  for (const { manifest: member } of members) {
    for (const field of FIELDS) {
      for (const [name, raw] of Object.entries(member[field] ?? {})) {
        if (typeof raw !== 'string') {
          continue
        }
        const spec = deref(name, raw)
        if (!counts.has(name)) {
          counts.set(name, { count: 0, fields: new Set(), ranges: new Map(), peerRanges: new Map(), precise: false, ranged: false })
        }
        const row = counts.get(name)
        row.count += 1
        row.fields.add(field)
        row.ranges.set(spec, (row.ranges.get(spec) ?? 0) + 1)
        if (field === 'peerDependencies' && !/^\d+\.\d+\.\d+/.test(spec)) {
          row.peerRanges.set(spec, (row.peerRanges.get(spec) ?? 0) + 1)
        }
        const group = referenceGroup(raw)
        if (group !== null && group !== 'peer') {
          row.precise = true
        }
        if (group === 'peer') {
          row.ranged = true
        }
      }
    }
  }

  const tables = new Map()
  const peer = {}
  const conflicts = []
  for (const [name, row] of [...counts.entries()].sort(([left], [right]) => left.localeCompare(right))) {
    if (internal.has(name)) {
      continue
    }
    const version = resolved.get(name)
    if (version === undefined || row.count < 2) {
      continue
    }
    const alias = [...row.ranges.keys()].find((spec) => spec.startsWith('npm:'))
    if (alias !== undefined) {
      const group = existingGroups.get(name) ?? classify(name, row)
      if (!tables.has(group)) {
        tables.set(group, {})
      }
      tables.get(group)[name] = alias
    } else {
      const exacts = [...row.ranges.keys()].filter((spec) => /^\d+\.\d+\.\d+/.test(spec))
      const offPin = exacts.filter((spec) => spec !== version)
      if (offPin.length) {
        conflicts.push({
          name,
          reason: `精确钉版与解析版本不同（${offPin.join(' / ')} vs ${version}）`,
          specs: [...row.ranges.entries()].sort((left, right) => right[1] - left[1]).map(([spec, count]) => `${count}× ${spec}`)
        })
        continue
      }
      const ranges = [...row.ranges.keys()].filter((spec) => !/^\d+\.\d+\.\d+/.test(spec))
      const unsatisfied = ranges.filter((spec) => !satisfies(version, spec))
      if (unsatisfied.length) {
        conflicts.push({
          name,
          reason: `范围写法不覆盖 ${version}`,
          specs: [...row.ranges.entries()].sort((left, right) => right[1] - left[1]).map(([spec, count]) => `${count}× ${spec}`)
        })
        continue
      }
      const peerOnly = row.fields.size === 1 && row.fields.has('peerDependencies')
      if (!peerOnly || row.precise) {
        const group = existingGroups.get(name) ?? classify(name, row)
        if (!tables.has(group)) {
          tables.set(group, {})
        }
        tables.get(group)[name] = version
      }
    }
    if (row.peerRanges.size) {
      peer[name] = [...row.peerRanges.entries()].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))[0][0]
    }
  }

  const sortedCatalogGroups = [...tables.entries()].sort(([left], [right]) => groupOrder(left) - groupOrder(right) || left.localeCompare(right))
  const groupedCatalogs = Object.fromEntries(sortedCatalogGroups.map(([group, table]) => [group, Object.fromEntries(Object.entries(table).sort(([left], [right]) => left.localeCompare(right)))]))
  if (Object.keys(peer).length) {
    groupedCatalogs.peer = Object.fromEntries(Object.entries(peer).sort(([left], [right]) => left.localeCompare(right)))
  }
  // catalog 是给历史调用方与测试的扁平只读视图；CLI 输出和新根清单一律使用 catalogs。
  const catalog = Object.assign({}, ...Object.values(Object.fromEntries(sortedCatalogGroups)))
  return { catalog, catalogs: groupedCatalogs, conflicts }
}

/** 检查版本是否落在本仓出现过的基础 semver 写法中。 */
function satisfies(version, spec) {
  const parse = (text) => {
    const match = text.match(/^(\^|~|>=)?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/)
    if (match === null) {
      return null
    }
    return {
      op: match[1] ?? '',
      major: Number(match[2]),
      minor: match[3] === undefined ? null : Number(match[3]),
      patch: match[4] === undefined ? null : Number(match[4])
    }
  }
  const current = parse(version)
  if (current === null || current.minor === null || current.patch === null) {
    return false
  }
  return spec.split('||').some((part) => {
    const trimmed = part.trim()
    if (trimmed === '*' || trimmed === '') {
      return true
    }
    const target = parse(trimmed)
    if (target === null) {
      return false
    }
    const { op, major, minor, patch } = target
    if (op === '' && minor !== null && patch !== null) {
      return current.major === major && current.minor === minor && current.patch === patch
    }
    if (op === '^' || op === '') {
      if (current.major !== major) {
        return false
      }
      if (minor === null) {
        return true
      }
      if (patch === null) {
        return current.minor >= minor
      }
      return current.minor > minor || (current.minor === minor && current.patch >= patch)
    }
    if (op === '~') {
      if (current.major !== major) {
        return false
      }
      if (minor === null) {
        return true
      }
      if (patch === null) {
        return current.minor === minor
      }
      return current.minor === minor && current.patch >= patch
    }
    const targetMinor = minor ?? 0
    const targetPatch = patch ?? 0
    if (current.major !== major) {
      return current.major > major
    }
    if (current.minor !== targetMinor) {
      return current.minor > targetMinor
    }
    return current.patch >= targetPatch
  })
}

/**
 * 把清单字面量改写成具名 `catalog:<组>`。返回 `{ changes, skipped }`，默认不写盘。
 * peerDependencies 优先使用 catalogs.peer；其它字段按值与精确目录严格匹配。
 */
export function rewrite(root, { apply = false } = {}) {
  const { manifest, catalogs, peer } = catalogOf(root)
  const exactIndexes = exactIndexesOf(manifest)
  const members = workspaceMembersOf(root)
  const internal = new Set(members.map((member) => member.manifest.name).filter(Boolean))
  const changes = []
  const skipped = []
  const touched = new Set()

  for (const member of members) {
    const rel = relative(root, member.file).split('\\').join('/')
    const raw = readFileSync(member.file, 'utf8')
    let next = raw
    for (const field of FIELDS) {
      for (const [name, spec] of Object.entries(member.manifest[field] ?? {})) {
        if (typeof spec !== 'string' || spec.startsWith('catalog:') || internal.has(name) || spec.startsWith('file:') || spec.startsWith('workspace:')) {
          continue
        }
        const exactChoices = exactIndexes.get(name) ?? []
        let target = null
        if (field === 'peerDependencies' && Object.hasOwn(peer, name)) {
          const peerValue = peer[name]
          const actual = resolvedOf(root).get(name)
          if (spec === peerValue || (actual !== undefined && satisfies(actual, spec) && satisfies(actual, peerValue))) {
            target = 'catalog:peer'
          }
        }
        if (target === null) {
          const matching = exactChoices.find((choice) => choice.value === spec)
          if (matching) {
            target = referenceSpec(matching.group)
          } else if (exactChoices.length === 1) {
            target = referenceSpec(exactChoices[0].group)
          }
        }
        if (target === null) {
          if (Object.hasOwn(peer, name) && exactChoices.length === 0) {
            skipped.push({ manifest: rel, field, name, reason: `只在 catalogs.peer 里有范围（${peer[name]}），${field} 需要精确目录` })
          }
          continue
        }
        const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const escapedSpec = spec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const pattern = new RegExp(`("${escapedName}"\\s*:\\s*)"${escapedSpec}"`)
        const fieldBlock = new RegExp(`"${field}"\\s*:\\s*\\{([^{}]*)\\}`, 'g')
        const before = next
        next = next.replace(fieldBlock, (block, body) => pattern.test(body) ? block.replace(pattern, `$1"${target}"`) : block)
        if (next !== before) {
          changes.push({ manifest: rel, field, name, from: spec, to: target })
          touched.add(rel)
        }
      }
    }
    if (apply && next !== raw) {
      writeFileSync(member.file, next)
    }
  }
  return { changes, skipped, manifests: touched.size }
}

// ── CLI ─────────────────────────────────────────────────────────────────────
const invokedDirectly = process.argv[1] !== undefined && process.argv[1].endsWith('catalog.mjs')
if (invokedDirectly) {
  const mode = process.argv.includes('--check')
    ? 'check'
    : process.argv.includes('--emit')
      ? 'emit'
      : process.argv.includes('--rewrite')
        ? 'rewrite'
        : null
  if (mode === null) {
    console.error(
      '用法：node studio/scripts/new-package/catalog.mjs --check | --emit | --rewrite [--apply]\n' +
        '  --check     清单与 catalogs 是否还对得上（只读）\n' +
        '  --emit      打印候选 catalogs（只读）\n' +
        '  --rewrite   把清单字面量改写成 catalog:<组>（默认只打印计划，--apply 才写盘）'
    )
    process.exit(2)
  }
  const root = workspaceRootOf()
  if (root === null) {
    console.error('[catalog] 找不到工作区根（含 bun.lock 与 package.json 的目录）')
    process.exit(2)
  }
  if (mode === 'emit') {
    const { conflicts, catalogs } = emit(root)
    console.log(JSON.stringify({ catalogs }, null, 2))
    if (conflicts.length) {
      console.error(`[catalog] ${conflicts.length} 个包名存在多种写法，未收进 catalogs（需人工决定）：`)
      for (const { name, specs } of conflicts) {
        console.error(`  - ${name}: ${specs.join(' / ')}`)
      }
    }
    process.exit(0)
  }
  if (mode === 'rewrite') {
    const applied = process.argv.includes('--apply')
    const { changes, skipped, manifests } = rewrite(root, { apply: applied })
    console.log(`[catalog] ${applied ? '已改写' : '将改写（--apply 才落盘）'} ${changes.length} 行 / ${manifests} 份清单`)
    for (const change of changes.slice(0, 20)) {
      console.log(`  ${change.manifest} ${change.field}["${change.name}"]: ${change.from} → ${change.to}`)
    }
    if (changes.length > 20) {
      console.log(`  … 另有 ${changes.length - 20} 行`)
    }
    if (skipped.length) {
      console.error(`[catalog] ${skipped.length} 处未改写（需要人工决定）：`)
      for (const row of skipped.slice(0, 10)) {
        console.error(`  - ${row.manifest} ${row.field}["${row.name}"]：${row.reason}`)
      }
    }
    process.exit(0)
  }
  const { manifest, catalogs } = catalogOf(root)
  if (!manifest.catalog && Object.keys(catalogs).length === 0) {
    const candidate = emit(root)
    console.error(
      `[catalog] 工作区根 ${relative(process.cwd(), root) || '.'} 的 package.json 没有 catalogs。\n` +
        `  候选规模：${Object.entries(candidate.catalogs).map(([group, table]) => `${group} ${Object.keys(table).length} 条`).join(' + ')}。\n` +
        '  先跑 `node studio/scripts/new-package/catalog.mjs --emit > /tmp/catalogs.json`，与锁文件解析结果比对后再写进根清单。'
    )
    process.exit(1)
  }
  const { problems, warnings, stats } = check(root)
  const groupSummary = Object.entries(stats.groups).map(([group, count]) => `${group} ${count} 条`).join('、')
  console.log(`[catalog] ${stats.manifests} 份清单 / ${stats.entries} 条依赖；catalog:<组> 用了 ${stats.catalogUses} 次；${groupSummary}`)
  if (stats.unused.length) {
    console.log(`[catalog] 暂无引用的目录项 ${stats.unused.length} 个：${stats.unused.join(', ')}`)
  }
  if (stats.uncatalogued.length) {
    console.log(`[catalog] 还没收进 catalogs 的包名 ${stats.uncatalogued.length} 个（按引用数排序，前 12）：`)
    for (const row of stats.uncatalogued.slice(0, 12)) {
      console.log(`  · ${row.name}：${row.specs.join(' / ')}（${row.count} 处 / ${row.manifests} 份清单）`)
    }
  }
  for (const warning of warnings.slice(0, 10)) {
    console.warn(`  ~ ${warning}`)
  }
  if (problems.length) {
    console.error(`[catalog] 不一致 ${problems.length} 项：`)
    for (const problem of problems) {
      console.error(`  - ${problem}`)
    }
    process.exit(1)
  }
  console.log('[catalog] 清单与 catalogs 一致，无问题')
}
