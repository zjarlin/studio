import { readFileSync } from 'node:fs'
import { analyzeAssetGraph, evaluateAssets, previewResource } from './assets.mjs'
import { planAssetImport } from './imports.mjs'
import { run } from './script.mjs'

// 宿主仅通过标准输入提交定义和采样；用户表达式不具有 Node 或文件访问能力。
try {
  const input = JSON.parse(readFileSync(0, 'utf8'))
  const actions = {
    preview: () => previewResource(input.resource, input.arguments, input.assets, input.observations, input.now),
    'plan-import': () => planAssetImport(input.source, input.target, input.request, input.targetDevices),
    analyze: () => analyzeAssetGraph(input.assets),
    // 执行一个脚本资产：宿主把流程变量作为沙箱变量传入，取执行后的变量表。
    // 脚本没有 Node/文件能力；`__result` 是脚本显式写出的结果变量，未写时返回整个变量表。
    script: () => run(String(input.source ?? ''), {
      variables: input.variables ?? {},
      context: input.context ?? {},
      functions: input.functions ?? {},
      objects: input.objects ?? {},
    }).variables,
  }
  const values = actions[input.action]?.() ?? evaluateAssets(input.assets, input.observations, input.now)
  process.stdout.write(JSON.stringify(values))
} catch (error) {
  process.stderr.write(String(error.message).slice(0, 2000))
  process.exitCode = 1
}
