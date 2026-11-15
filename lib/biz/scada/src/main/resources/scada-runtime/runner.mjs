import { readFileSync } from 'node:fs'
import { analyzeAssetGraph, analyzeAssetReferences, controlInputs, previewControl, evaluateAssets, functionDefinitions, previewResource, scriptReferences } from './assets.mjs'
import { planAssetImport } from './imports.mjs'
import { run } from './script.mjs'

// 宿主仅通过标准输入提交定义和采样；用户表达式不具有 Node 或文件访问能力。
try {
  const input = JSON.parse(readFileSync(0, 'utf8'))
  const actions = {
    'control-devices': () => controlInputs(input.resource, input.assets, input.mode).filter((asset) => asset.content.source === 'DEVICE').map((asset) => asset.content.deviceId),
    'control-preview': () => previewControl(input.resource, input.assets, input.observations, input.now, input.mode, input.state, input.singleStep, input.apis ?? {}),
    preview: () => previewResource(input.resource, input.arguments, input.assets, input.observations, input.now, input.apis ?? {}),
    'plan-import': () => planAssetImport(input.source, input.target, input.request, input.targetDevices),
    analyze: () => analyzeAssetGraph(input.assets),
    // 流程变量优先；未提供的租户位号按共享资产求值语义读取，坏质量不补零。
    script: () => {
      const source = String(input.source ?? '')
      const supplied = input.variables ?? {}
      const assets = input.assets ?? []
      const references = scriptReferences({ content: { source } })
      const required = new Set(references.variables)
      const script = assets.find((asset) => asset.kind === 'SCRIPT' && asset.code === input.scriptCode)
      if (script) {
        const byId = new Map(assets.map((asset) => [asset.id, asset]))
        const edges = new Map()
        for (const reference of analyzeAssetReferences(assets).references) {
          if (!edges.has(reference.sourceId)) edges.set(reference.sourceId, [])
          edges.get(reference.sourceId).push(reference.targetId)
        }
        const pending = [script.id]
        const visited = new Set()
        while (pending.length) {
          const id = pending.pop()
          if (visited.has(id)) continue
          visited.add(id)
          for (const targetId of edges.get(id) ?? []) {
            const target = byId.get(targetId)
            if (target?.kind === 'VARIABLE') required.add(target.code)
            if (target?.kind === 'FUNCTION') pending.push(targetId)
          }
        }
      }
      const unresolved = [...required].filter((code) => !Object.hasOwn(supplied, code))
      const readings = evaluateAssets(assets, input.observations ?? {}, input.now ?? Date.now(), unresolved, input.apis ?? {})
      const failed = readings.find((reading) => reading.quality !== 'GOOD')
      if (failed) throw new Error(`位号 ${failed.code} 不可用（${failed.quality}）：${failed.message}`)
      const resolved = Object.fromEntries(readings.map((reading) => [reading.code, reading.value]))
      return run(source, {
        variables: { ...resolved, ...supplied },
        context: input.context ?? {},
        functions: { ...functionDefinitions(assets), ...(input.functions ?? {}) },
        objects: input.objects ?? {},
      }).variables
    },
  }
  const values = actions[input.action]?.() ?? evaluateAssets(input.assets, input.observations, input.now, undefined, input.apis ?? {})
  process.stdout.write(JSON.stringify(values))
} catch (error) {
  process.stderr.write(String(error.message).slice(0, 2000))
  process.exitCode = 1
}
