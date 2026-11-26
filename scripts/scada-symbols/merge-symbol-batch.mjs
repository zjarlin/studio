#!/usr/bin/env node
// 按批次合并图元：把 6 组编译产物（fixtures/src/batch<N>/<group>.compiled.json）合成一份夹具。
//
// 为什么不直接让每组直接写 final fixture：单组出错时只想重画那一组，不想因为另一组的
// 文件被改而整份重写；分开存也便于 git diff 看清「哪一组加了哪条」。合并期做的是**结构校验**：
// 条数与清单一致、code 全库唯一、category 落在协议枚举、字段只留协议认识的那几个。
//
// 输出：packages/common/components/canvas-kernel/frontend/catalog/fixtures/industrial-symbols-batch<N>.json
// 清单：studio/scripts/scada-symbols/batch<N>-plan.json（组内顺序 = 资产 id 顺序，绝不重排）
// 顺序：固定按 GROUPS 顺序（machines → vessels → valves → pipes → instruments → treatment），
//       组内按该批清单顺序 —— 顺序决定资产 id，必须稳定可复现。
//
// 用法（仓库根，本机可跑，不装依赖）：
//   node studio/scripts/scada-symbols/merge-symbol-batch.mjs --batch 3          # 生成/覆盖
//   node studio/scripts/scada-symbols/merge-symbol-batch.mjs --batch 3 --check   # 只校验
// 退出码：0 全绿 / 1 有问题。
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const studioRoot = resolve(here, '../..')
const FIXTURE_DIR = resolve(studioRoot, 'packages/common/components/canvas-kernel/frontend/catalog/fixtures')

const { SYMBOL_CATEGORIES, validateSymbolDefinition } = await import(
  resolve(studioRoot, 'packages/common/components/canvas-kernel/frontend/catalog/catalog.mjs')
)

/** 组顺序即 id 顺序；不要排序，排序会让已分配的资产 id 漂移。 */
const GROUPS = ['machines', 'vessels', 'valves', 'pipes', 'instruments', 'treatment']

const args = process.argv.slice(2)
const batchAt = args.indexOf('--batch')
const BATCH = batchAt >= 0 && args[batchAt + 1] ? Number(args[batchAt + 1]) : 2
if (!Number.isInteger(BATCH) || BATCH < 2) {
  console.error('--batch 需要一个 ≥2 的整数批次号（批 1 没有 SVG 源）')
  process.exit(2)
}
const BATCH_LABEL = `batch${BATCH}`
const SOURCE_DIR = resolve(FIXTURE_DIR, `src/${BATCH_LABEL}`)
const OUTPUT = resolve(FIXTURE_DIR, `industrial-symbols-${BATCH_LABEL}.json`)
const PLAN_PATH = resolve(here, `batch${BATCH}-plan.json`)

if (!existsSync(PLAN_PATH)) {
  console.error(`[merge-${BATCH_LABEL}] 清单不存在：${PLAN_PATH}`)
  process.exit(1)
}
const plan = JSON.parse(readFileSync(PLAN_PATH, 'utf8'))

const problems = []
const fail = (where, message) => problems.push(`${where}: ${message}`)

/**
 * 每组的设备族约束：`null` 表示这组**必须没有** equipmentType。
 *
 * 必须钉死，因为 `equipmentType` 会被 3D 转换当作设备族默认值：管件/仪表声明了
 * 设备族会让「一根管子」在 3D 里长出泵的几何。反过来机器/罐/阀/处理单元缺了它，
 * 用户画完连线就得不到工艺端口。
 */
const EQUIPMENT_RULES = {
  machines: new Set(['pump', 'blower', 'filter', 'motor', 'scraper', 'heat-exchanger']),
  vessels: new Set(['tank', 'filter']),
  valves: new Set(['valve']),
  pipes: null,
  instruments: null,
  // 构筑物按平面/剖面形态分族：矩形池 basin、圆形池 circular-basin、罐 tank、
  // 滤池 filter、搅拌/曝气设备 mixer/blower、换热与冷却塔 heat-exchanger/cooling-tower。
  treatment: new Set([
    'basin', 'circular-basin', 'tank', 'filter',
    'mixer', 'blower', 'heat-exchanger', 'cooling-tower'
  ])
}

/**
 * 已上线批次（除本批以外）的全部 code：本批不得复用。
 * 复用会让迁移里「同 code 跳过」把新图元静默丢掉 —— 迁移成功、图元不见。
 */
function earlierCodes() {
  const codes = new Map()
  for (const file of readdirSync(FIXTURE_DIR)) {
    if (!/^industrial-symbols(-batch\d+)?\.json$/.test(file)) continue
    if (resolve(FIXTURE_DIR, file) === OUTPUT) continue
    const value = JSON.parse(readFileSync(resolve(FIXTURE_DIR, file), 'utf8'))
    for (const symbol of Array.isArray(value) ? value : value.symbols) codes.set(symbol.code, file)
  }
  return codes
}
const taken = earlierCodes()

/** 落库协议字段（顺序也照这个，产出字节才稳定）。`note` 只留在源文件里，不进夹具。 */
function protocolSymbol(symbol) {
  return {
    code: symbol.code,
    name: symbol.name,
    category: symbol.category,
    width: symbol.width,
    height: symbol.height,
    ...(symbol.equipmentType ? { equipmentType: symbol.equipmentType } : {}),
    parts: symbol.parts,
    ports: symbol.ports,
    signals: symbol.signals
  }
}

const merged = []
const seen = new Map()
for (const group of GROUPS) {
  const sourcePath = resolve(SOURCE_DIR, `${group}.json`)
  const compiledPath = resolve(SOURCE_DIR, `${group}.compiled.json`)
  if (!existsSync(sourcePath)) {
    fail(group, `源文件不存在：${sourcePath}`)
    continue
  }
  if (!existsSync(compiledPath)) {
    fail(group, `编译产物不存在，请先跑 compile-symbol-sources.mjs --batch ${BATCH} ${group}`)
    continue
  }
  const expected = plan[group].map(([code, name]) => ({ code, name }))
  const compiled = JSON.parse(readFileSync(compiledPath, 'utf8')).symbols
  const byCode = new Map(compiled.map((symbol) => [symbol.code, symbol]))

  if (compiled.length !== expected.length) {
    fail(group, `编译出 ${compiled.length} 条，清单要求 ${expected.length} 条`)
  }
  for (const { code, name } of expected) {
    const symbol = byCode.get(code)
    if (!symbol) {
      fail(group, `清单里的 ${code} 没有编译产物`)
      continue
    }
    if (symbol.name !== name) fail(group, `${code} 的名字是「${symbol.name}」，清单要求「${name}」`)
    if (symbol.category !== group) fail(group, `${code} 的 category=${symbol.category}，应为 ${group}`)
    if (!SYMBOL_CATEGORIES.includes(symbol.category)) fail(group, `${code} 的 category 不在协议枚举里`)
    if (taken.has(code)) fail(group, `${code} 与已上线批次撞车（${taken.get(code)}）`)
    if (seen.has(code)) fail(group, `${code} 与 ${seen.get(code)} 组撞车`)
    seen.set(code, group)
    const rule = EQUIPMENT_RULES[group]
    if (rule === null) {
      if (symbol.equipmentType !== undefined) fail(group, `${code} 不该声明 equipmentType（本组没有设备族），实际是 ${symbol.equipmentType}`)
    } else if (!symbol.equipmentType) {
      fail(group, `${code} 缺少 equipmentType（本组图元要有默认设备族）`)
    } else if (!rule.has(symbol.equipmentType)) {
      fail(group, `${code} 的 equipmentType=${symbol.equipmentType} 不属于本组允许的 ${[...rule].join('/')}`)
    }
    try {
      validateSymbolDefinition(symbol)
    } catch (error) {
      fail(group, `${code} 未通过图元协议校验：${error.message}`)
      continue
    }
    merged.push(protocolSymbol(symbol))
  }
  // 编译产物里多出清单外的 code，说明有人改了源文件却没更新清单（资产 id 顺序会对不上）。
  for (const symbol of compiled) {
    if (!expected.some((item) => item.code === symbol.code)) fail(group, `编译产物里的 ${symbol.code} 不在清单内`)
  }
}

const total = Object.values(plan).reduce((sum, list) => sum + list.length, 0)
if (merged.length !== total) fail('merge', `合并出 ${merged.length} 条，清单合计 ${total} 条`)
if (new Set(merged.map((symbol) => symbol.code)).size !== merged.length) fail('merge', '合并后仍有重复 code')

if (problems.length) {
  console.log(`[merge-${BATCH_LABEL}] 失败 ${problems.length} 条：`)
  for (const problem of problems) console.log(`  ✗ ${problem}`)
  process.exit(1)
}

const text = JSON.stringify(merged, null, 1) + '\n'
const checkOnly = process.argv.includes('--check')
const current = existsSync(OUTPUT) ? readFileSync(OUTPUT, 'utf8') : null
if (checkOnly) {
  if (current !== text) {
    console.log(`[merge-${BATCH_LABEL}] STALE ${OUTPUT}（与编译产物不一致，请重跑合并）`)
    process.exit(1)
  }
  console.log(`[merge-${BATCH_LABEL}] OK ${merged.length} 条`)
} else if (current === text) {
  console.log(`[merge-${BATCH_LABEL}] 未变化 ${OUTPUT}（${merged.length} 条）`)
} else {
  writeFileSync(OUTPUT, text)
  console.log(`[merge-${BATCH_LABEL}] 写入 ${OUTPUT}（${merged.length} 条）`)
}
const parts = merged.reduce((sum, symbol) => sum + symbol.parts.length, 0)
const withEquipment = merged.filter((symbol) => symbol.equipmentType).length
console.log(
  `[merge-${BATCH_LABEL}] ${GROUPS.map((group) => `${group}=${merged.filter((s) => s.category === group).length}`).join(' ')} ` +
    `共 ${parts} 部件 / ${withEquipment} 条带设备族`
)
