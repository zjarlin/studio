// 模板里引用的文案键必须真的存在。
//
// 缺键的症状很安静：`vue-i18n` 在 `missingWarn: false` 下把键名原样渲染出来（宿主
// 注册时就是这样配的），于是按钮上写着「iotAssembly.copyApply」，构建、类型检查、
// 单测全绿，只有人眼能发现。这条用例把「模板 → 文案包」这一跳钉住。
//
// 覆盖范围：装配切片自己的模板与脚本，前缀只认本包注册的三个命名空间
// （`iotAssembly` / `iotSetup` / `iotModels`，见 `frontend/assembly-starter.ts`）。
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import test from 'node:test'

import { en as assemblyEn, zhCN as assembly } from '../frontend/views/iot/assembly/shared/messages.ts'
import { en as setupEn, zhCN as setup } from '../frontend/views/iot/assembly/shared/setupMessages.ts'
import { en as modelsEn, zhCN as models } from '../frontend/views/iot/assembly/shared/modelMessages.ts'

const roots = [
  resolve('frontend/views/iot/assembly'),
  resolve('frontend/views/iot/ingestion')
]

/** 文案包：扁平键（模板里写的就是扁平路径，如 `states.RUNNING`）。 */
function flatten(value, prefix = '', into = new Set()) {
  if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) flatten(child, prefix ? `${prefix}.${key}` : key, into)
    return into
  }
  into.add(prefix)
  return into
}

const namespaces = {
  iotAssembly: flatten(assembly),
  iotSetup: flatten(setup),
  iotModels: flatten(models)
}
const namespacesEn = {
  iotAssembly: flatten(assemblyEn),
  iotSetup: flatten(setupEn),
  iotModels: flatten(modelsEn)
}

function filesUnder(directory) {
  const found = []
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry)
    if (statSync(path).isDirectory()) found.push(...filesUnder(path))
    else if (/\.(vue|ts)$/.test(entry)) found.push(path)
  }
  return found
}

/** 模板/脚本里 `t('iotAssembly.xxx')` 与 `t(\`iotAssembly.${...}\`)` 两种写法。 */
const literal = /\bt\(\s*['"](iot(?:Assembly|Setup|Models))\.([A-Za-z0-9_.]+)['"]/g
const dynamic = /\bt\(\s*`(iot(?:Assembly|Setup|Models))\.\$\{/g

test('模板引用的文案键都存在（静态键）', () => {
  const missing = []
  for (const root of roots) {
    for (const file of filesUnder(root)) {
      const source = readFileSync(file, 'utf8')
      for (const match of source.matchAll(literal)) {
        const [, namespace, key] = match
        if (!namespaces[namespace]?.has(key)) missing.push(`${file.replace(process.cwd() + '/', '')}: ${namespace}.${key}`)
      }
    }
  }
  assert.deepEqual(missing, [], '缺失的文案键：\n' + missing.join('\n'))
})

test('动态拼接的文案键至少前缀有落点（拼错命名空间不会被发现）', () => {
  const missing = []
  for (const root of roots) {
    for (const file of filesUnder(root)) {
      const source = readFileSync(file, 'utf8')
      for (const match of source.matchAll(dynamic)) {
        // 动态段无法静态核对，但「命名空间里一条都没有」仍然说明拼错了。
        if (namespaces[match[1]]?.size === 0) missing.push(file)
      }
    }
  }
  assert.deepEqual(missing, [])
})

test('中英文案键集一致（少一条英文就等于线上露出中文）', () => {
  const problems = []
  for (const namespace of Object.keys(namespaces)) {
    const zh = namespaces[namespace]
    const en = namespacesEn[namespace]
    for (const key of zh) if (!en.has(key)) problems.push(`${namespace}.${key} 缺英文`)
    for (const key of en) if (!zh.has(key)) problems.push(`${namespace}.${key} 缺中文`)
  }
  assert.deepEqual(problems, [], '中英不一致：\n' + problems.join('\n'))
})

test('抽查：拷贝功能的每个键都真的注册到了 iotAssembly 命名空间', () => {
  const keys = [...namespaces.iotAssembly].filter((key) => key.startsWith('copy'))
  assert.ok(keys.length >= 15, '拷贝相关文案键太少：' + keys.join(','))
  for (const key of keys) assert.ok(namespacesEn.iotAssembly.has(key), key)
})
