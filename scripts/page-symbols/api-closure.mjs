import fs from 'node:fs'

/**
 * 接口库闭环统计：源码调用 → 已登记 API 资产 → 浏览器里真的发出过请求。
 *
 * 三个环节各自可证：
 * 1. 调用清单来自 host-api-assets.json 的 mappings（页面请求门面与源码图元的直接 invokeApi 调用）；
 * 2. 登记状态用 bundle 里真实存在的 API code 判定，不看「应该有」；
 * 3. 执行状态只认浏览器证据里记录的请求 method + path，不认「编译通过」。
 */

/** `{{param}}` 展开成分段通配：既匹配 PathVariable，也匹配 query 前缀。 */
export function urlTemplateToRegExp(url) {
  const pattern = url
    .trim()
    .split(/\{\{[^}]+\}\}/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('[^/?#]*')
  return new RegExp(`^${pattern}$`)
}

export function requestMatches(method, url, request) {
  if (String(request?.method ?? '').toLowerCase() !== String(method ?? '').toLowerCase()) {
    return false
  }
  const path = String(request?.path ?? request?.url ?? '').split('?')[0]
  return urlTemplateToRegExp(url).test(path)
}

/** 浏览器证据的请求列表不统一：兼容 fixtureRequests / requests / network / calls 四种字段。 */
export function requestsOf(proof) {
  const candidates = [proof?.fixtureRequests, proof?.requests, proof?.network, proof?.calls]
  return candidates.find((value) => Array.isArray(value)) ?? []
}

function describe(identity, mapping, assets, requests) {
  const code = mapping.assetCode ?? null
  const asset = code ? assets.get(code) : undefined
  const registered = Boolean(asset)
  const executed = registered && (mapping.method === 'INVOKE'
    ? requests.some((request) => request.code === code)
    : requests.some((request) => requestMatches(asset.content?.method, asset.content?.url, request)))
  return {
    id: identity,
    method: mapping.method,
    code,
    registered,
    executed,
    status: mapping.status ?? null,
    publishable: mapping.publishable === true,
    blockers: mapping.blockers ?? [],
    sourcePath: mapping.source?.path ?? null,
    consumers: mapping.consumerEntries?.length
      ? mapping.consumerEntries
      : [mapping.source?.path ?? 'unknown'],
  }
}

export function buildApiClosure({ bundle, hostApiAssetsList = [], proofs = [] }) {
  const assets = new Map()
  for (const asset of bundle?.assets ?? []) {
    if (asset.kind === 'API') {
      assets.set(asset.code, asset)
    }
  }
  const requests = proofs.flatMap((proof) => requestsOf(proof))

  // 多份 host-api-assets 来自同一批源码的不同切片：映射 id 相同就是同一条调用，
  // 后到的文件只用来补「映射得更远」的版本，不能把同一条调用重复计数。
  const byIdentity = new Map()
  for (const file of hostApiAssetsList) {
    for (const mapping of file?.mappings ?? []) {
      const identity = mapping.id ?? `${mapping.source?.path}#${mapping.source?.offset}#${mapping.method}`
      const previous = byIdentity.get(identity)
      if (!previous || (!previous.assetCode && mapping.assetCode)) {
        byIdentity.set(identity, mapping)
      }
    }
  }

  const mappings = [...byIdentity.entries()]
    .map(([identity, mapping]) => describe(identity, mapping, assets, requests))
    .sort((left, right) => String(left.id).localeCompare(String(right.id)))

  const perSource = new Map()
  for (const row of mappings) {
    for (const consumer of row.consumers) {
      const source = perSource.get(consumer) ?? { source: consumer, calls: 0, registered: 0, executed: 0, blocked: 0 }
      source.calls += 1
      source.registered += row.registered ? 1 : 0
      source.executed += row.executed ? 1 : 0
      source.blocked += row.registered ? 0 : 1
      perSource.set(consumer, source)
    }
  }

  // 未登记的调用按阻塞原因归类：这才是「接口库还缺什么」的可执行清单。
  const blockers = new Map()
  for (const row of mappings.filter((item) => !item.registered)) {
    const reasons = row.blockers.length ? row.blockers : [`no-asset-code:${row.status ?? 'unknown'}`]
    for (const reason of reasons) {
      blockers.set(reason, (blockers.get(reason) ?? 0) + 1)
    }
  }

  return {
    totals: {
      calls: mappings.length,
      registered: mappings.filter((row) => row.registered).length,
      executed: mappings.filter((row) => row.executed).length,
      unregistered: mappings.filter((row) => !row.registered).length,
      bundleApis: assets.size,
      proofs: proofs.length,
      recordedRequests: requests.length,
    },
    unregisteredByBlocker: Object.fromEntries(
      [...blockers.entries()].sort((left, right) => right[1] - left[1]),
    ),
    sources: [...perSource.values()].sort((left, right) => right.calls - left.calls),
    mappings,
  }
}

if (process.argv[1]?.endsWith('api-closure.mjs')) {
  const [bundleFile, destination, ...rest] = process.argv.slice(2)
  if (!bundleFile || !destination) {
    console.error('用法: node api-closure.mjs <bundle.json> <out.json> [--api <host-api-assets.json>…] [--proof <proof.json>…]')
    process.exit(2)
  }
  const apiFiles = []
  const proofFiles = []
  for (let index = 0; index < rest.length; index += 1) {
    const flag = rest[index]
    if (flag === '--api') {
      apiFiles.push(rest[index + 1])
      index += 1
    } else if (flag === '--proof') {
      proofFiles.push(rest[index + 1])
      index += 1
    }
  }
  const report = buildApiClosure({
    bundle: JSON.parse(fs.readFileSync(bundleFile, 'utf8')),
    hostApiAssetsList: apiFiles.map((file) => JSON.parse(fs.readFileSync(file, 'utf8'))),
    proofs: proofFiles.map((file) => JSON.parse(fs.readFileSync(file, 'utf8'))),
  })
  fs.writeFileSync(destination, `${JSON.stringify(report, null, 2)}\n`)
  const { totals } = report
  console.log(`API_CLOSURE calls=${totals.calls} registered=${totals.registered} executed=${totals.executed} unregistered=${totals.unregistered} bundleApis=${totals.bundleApis} proofs=${totals.proofs}`)
}
