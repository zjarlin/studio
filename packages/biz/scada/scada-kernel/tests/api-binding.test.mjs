import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DrawingError, validateApiBinding } from '../frontend/graphics/scene-core.mjs'

// 图元接口取值的字段路径语法。
//
// 这条测试守的是「契约在四份实现之间一致」：同一句 `[0].name` 必须同时被
// 浏览器场景校验（本文件）、取值读取器（`api-value.mjs`）、JVM 场景校验
// （`ScadaAssetValidation.kt`）与 JVM 运行时变量表（`scada-runtime/assets.mjs`）接受。
// 曾经四份都要求首段是标识符，于是「试读面板点第一个字段 → 保存」对列表类接口
// 必然失败：`/users` 的响应根是数组，摊平后的第一条路径就是 `[0].id`。
const accept = [
  '[0]',
  '[0].name',
  '[0].id',
  '[12].addr.city',
  '[0][1]',
  'ab[0]',
  '$',
  '$[0]',
  '$.data',
  'data.trend[0].value',
  'users[0].name',
  '_private[0]',
  '$weird[0].$ok'
]
const reject = [
  '',
  ' ',
  'a-b',
  '.a',
  'a.',
  '[0].',
  '[]',
  '[a]',
  '[ 0]',
  '[0]x',
  '[12345].a',
  'a..b',
  'a b',
  'a["b"]',
  "a['b']",
  'a(); b',
  'a[0].b[0].'
]

test('接口取值路径接受数组根与下标组合', () => {
  for (const path of accept) {
    assert.doesNotThrow(
      () => validateApiBinding({ code: 'users', path, maxAgeMillis: 30000 }),
      `应接受 ${JSON.stringify(path)}`
    )
  }
})

test('接口取值路径拒绝表达式、空段与超长下标', () => {
  for (const path of reject) {
    assert.throws(
      () => validateApiBinding({ code: 'users', path, maxAgeMillis: 30000 }),
      (error) => error instanceof DrawingError && error.code === 'invalidBinding',
      `应拒绝 ${JSON.stringify(path)}`
    )
  }
})

test('列表接口的典型路径能取到第一行字段，而不是报 invalidBinding', () => {
  // 用户示例 `https://example.test/users` 的真实形状：根是数组。
  // 这一跳以前是断的——试读面板把 `[0].id` 填进绑定，保存时报 invalidBinding。
  const binding = validateApiBinding({ code: 'users', path: '[0].name', maxAgeMillis: 30000 })
  assert.deepEqual(binding, { code: 'users', path: '[0].name', maxAgeMillis: 30000 })
})

test('取值脚本仍然优先，但 path 合法性与脚本无关', () => {
  // 两者都给时脚本优先，但仍然要求 path 合法：配置不能看起来生效实则被忽略。
  assert.throws(
    () => validateApiBinding({ code: 'users', path: 'a-b', script: 'value = 1', maxAgeMillis: 1000 }),
    (error) => error.code === 'invalidBinding'
  )
  assert.doesNotThrow(() =>
    validateApiBinding({ code: 'users', path: '[0].name', script: 'value = 1', maxAgeMillis: 1000 })
  )
})

test('JVM 场景校验的路径正则与浏览器一致', () => {
  // Kotlin 侧不能 import 本文件，两边靠这条用例钉住同一套语法：
  // 任一侧放行/拒绝不一致时，用户会看到「浏览器能存、后端存不了」这种最难查的错。
  const source = readFileSync(
    new URL(
      // 包在 `biz/scada/scada-kernel`：到仓库根 `studio/` 是五层（多出来的 `scada/` 是域分组目录）。
      '../../../../../lib/biz/iot/iot-scada/src/main/kotlin/site/addzero/biz/iot/scada/ScadaAssetValidation.kt',
      import.meta.url
    ),
    'utf8'
  )
  const match = /private val DRAWING_API_PATH =\s*\n?\s*Regex\("([^"]+)"\)/.exec(source)
  assert.ok(match, '没找到 DRAWING_API_PATH：结构与测试不一致，请同步更新')
  // Kotlin 字符串里的 `\\[` 是正则的 `\[`；转成 JS 正则后与浏览器逐条对比。
  const kotlin = new RegExp(match[1].replace(/\\\\/g, '\\'))
  for (const path of accept) assert.ok(kotlin.test(path), `JVM 应接受 ${JSON.stringify(path)}`)
  for (const path of reject) assert.ok(!kotlin.test(path), `JVM 应拒绝 ${JSON.stringify(path)}`)
})

test('运行时变量表的路径正则与图元绑定一致', () => {
  const source = readFileSync(
    new URL('../../../../../lib/biz/scada/src/main/resources/scada-runtime/assets.mjs', import.meta.url),
    'utf8'
  )
  const match = /export const VARIABLE_API_PATH =\s*(\/.*\/)\n/.exec(source)
  assert.ok(match, '没找到 VARIABLE_API_PATH：结构与测试不一致，请同步更新')
  const runtime = new RegExp(match[1].slice(1, match[1].lastIndexOf('/')))
  for (const path of accept) assert.ok(runtime.test(path), `变量表应接受 ${JSON.stringify(path)}`)
  for (const path of reject) assert.ok(!runtime.test(path), `变量表应拒绝 ${JSON.stringify(path)}`)
})
