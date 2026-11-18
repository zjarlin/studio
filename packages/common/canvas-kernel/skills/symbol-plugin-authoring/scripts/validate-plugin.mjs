#!/usr/bin/env node
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { validateCanvasPlugin } from '../../../frontend/plugin/validate.mjs'

const input = process.argv[2]
if (!input) {
  console.error('用法：validate-plugin.mjs <plugin-module.mjs>')
  process.exit(2)
}

const modulePath = path.resolve(process.cwd(), input)
const loaded = await import(pathToFileURL(modulePath).href)
const candidates = Object.values(loaded).filter(
  (value) => value && typeof value === 'object' && typeof value.id === 'string' && Array.isArray(value.symbols)
)

if (candidates.length === 0) {
  console.error('未找到导出的 CanvasPlugin 对象')
  process.exit(1)
}

let failed = false
for (const plugin of candidates) {
  const errors = validateCanvasPlugin(plugin)
  if (errors.length === 0) {
    console.log(`插件 ${plugin.id} 校验通过`)
    continue
  }
  failed = true
  console.error(`插件 ${plugin.id} 校验失败：`)
  for (const error of errors) {
    console.error(`- ${error}`)
  }
}

process.exit(failed ? 1 : 0)
