import { readFileSync } from 'node:fs'
import { evaluateAssets, previewResource } from './assets.mjs'

// 宿主仅通过标准输入提交定义和采样；用户表达式不具有 Node 或文件访问能力。
try {
  const input = JSON.parse(readFileSync(0, 'utf8'))
  const values = input.action === 'preview'
    ? previewResource(input.resource, input.arguments, input.assets, input.observations, input.now)
    : evaluateAssets(input.assets, input.observations, input.now)
  process.stdout.write(JSON.stringify(values))
} catch (error) {
  process.stderr.write(String(error.message).slice(0, 2000))
  process.exitCode = 1
}
