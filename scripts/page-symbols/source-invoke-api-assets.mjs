import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { requireFrom } from '../lib/packages.mjs'

/**
 * 从已编译图元的多文件源码生成直接 invokeApi 调用映射。
 *
 * 编译产物只保存接口 code，不再保存原始 HTTP method/url；资产本身仍由 bundle
 * 唯一提供，因此这里不复制接口定义，只证明「哪个图元、哪个源码位置调用了哪个 code」。
 */
export function buildSourceInvokeApiAssets({ bundle, extractInvokeCalls, ts }) {
  const assets = new Map((bundle?.assets ?? [])
    .filter((asset) => asset.kind === 'API')
    .map((asset) => [asset.code, asset]))
  const mappings = []
  for (const symbol of bundle?.assets ?? []) {
    if (symbol.kind !== 'SYMBOL') continue
    const sourcePackage = symbol.content?.html?.sourcePackage
    for (const file of sourcePackage?.files ?? []) {
      const calls = extractInvokeCalls(ts, file.content, file.path)
      for (const call of calls) {
        const asset = call.assetCode ? assets.get(call.assetCode) : undefined
        const identity = crypto
          .createHash('sha256')
          .update(`${symbol.code}:${file.path}:${call.offset}:${call.call}`)
          .digest('hex')
          .slice(0, 20)
        const blockers = call.assetCode
          ? (asset ? [] : [`unknown-invoke-code:${symbol.code}:${call.assetCode}`])
          : call.blockers
        mappings.push({
          id: `source-invoke-${identity}`,
          source: {
            path: `${symbol.code}/${file.path}`,
            offset: call.offset,
            call: call.call,
          },
          method: call.method,
          assetCode: asset ? asset.code : null,
          consumerEntries: [symbol.code],
          status: call.status,
          publishable: Boolean(asset),
          blockers,
        })
      }
    }
  }
  return { version: 1, assets: [...assets.values()], mappings }
}

if (process.argv[1] && path.basename(process.argv[1]) === 'source-invoke-api-assets.mjs') {
  const [bundleFile, destination, root = path.resolve(import.meta.dirname, '../../..')] = process.argv.slice(2)
  if (!bundleFile || !destination) {
    console.error('用法: node source-invoke-api-assets.mjs <bundle.json> <out.json> [repository-root]')
    process.exit(2)
  }
  const { createRequire } = await import('node:module')
  const require = requireFrom(root)
  const ts = require('typescript')
  const { extractSourceInvokeApiCalls } = await import('./source-api-calls.mjs')
  const report = buildSourceInvokeApiAssets({
    bundle: JSON.parse(fs.readFileSync(bundleFile, 'utf8')),
    extractInvokeCalls: extractSourceInvokeApiCalls,
    ts,
  })
  fs.writeFileSync(destination, `${JSON.stringify(report, null, 2)}\n`)
  console.log(JSON.stringify({
    calls: report.mappings.length,
    registered: report.mappings.filter((mapping) => mapping.assetCode).length,
    unregistered: report.mappings.filter((mapping) => !mapping.assetCode).length,
  }))
}
