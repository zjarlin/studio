import assert from 'node:assert/strict'
import test from 'node:test'
import {
  apiLibraryAssets,
  mergeGlobalSymbols
} from '../frontend/graphics/symbol-library/global-symbols.ts'

// 两个回写入口的**合并方向是相反的**，混用一次就静默丢数据（左侧分栏变成「（空）」）。
// 这里锁的是那条约定本身，不是某个组件的写法：
//   · 全局图元库交上来的是「缓存 + 刚取到的图元」合并好的整份 → 直接替换；
//   · 接口库交上来的是整租户资产、**不含**图元分区 → 必须先拼回缓存里的图元。
const asset = (code, kind) => ({ id: code, code, name: code, kind, revision: '1', content: {} })

test('mergeGlobalSymbols：换掉图元分区，其余资产原样保留', () => {
  const merged = mergeGlobalSymbols(
    [asset('screen-1', 'SCREEN'), asset('old-symbol', 'SYMBOL'), asset('api-1', 'API')],
    [asset('new-symbol', 'SYMBOL')]
  )
  assert.deepEqual(merged.map((item) => item.code), ['screen-1', 'api-1', 'new-symbol'])
})

test('mergeGlobalSymbols：图元接口返回非图元资产时直接报错，不静默接受', () => {
  assert.throws(() => mergeGlobalSymbols([], [asset('x', 'SCREEN')]), /非图元资产/)
})

test('apiLibraryAssets：接口库回写不能清空图元分区', () => {
  // 缓存里已有 579 个图元和一张画面；接口库保存后交上来的只有租户资产（无 SYMBOL）。
  const current = [
    asset('screen-1', 'SCREEN'),
    asset('symbol-1', 'SYMBOL'),
    asset('symbol-2', 'SYMBOL')
  ]
  const tenantAssets = [asset('screen-1', 'SCREEN'), asset('api-1', 'API')]
  const next = apiLibraryAssets(current, tenantAssets)
  assert.deepEqual(next.map((item) => item.code), ['screen-1', 'api-1', 'symbol-1', 'symbol-2'])
  // 反过来如果走「直接替换」，图元就全没了 —— 这正是当初分栏显示「（空）」的原因。
  assert.equal(
    tenantAssets.filter((item) => item.kind === 'SYMBOL').length,
    0,
    '夹具本身要能复现事故：租户清单里一个图元都没有'
  )
})

test('apiLibraryAssets：载荷带了图元就以载荷为准，不用旧缓存盖掉新数据', () => {
  // `/state`、`/resource`、`/delete-resource` 的响应都会把全局图元拼在末尾。
  // 另一个标签页刚改过图元时，缓存是旧的那一份，必须让载荷赢。
  const current = [asset('symbol-1', 'SYMBOL'), asset('symbol-2', 'SYMBOL')]
  const tenantAssets = [asset('api-1', 'API'), asset('symbol-3', 'SYMBOL')]
  assert.deepEqual(apiLibraryAssets(current, tenantAssets).map((item) => item.code), ['api-1', 'symbol-3'])
})

test('apiLibraryAssets：载荷的图元分区顺序原样保留（顺序会进左侧目录树）', () => {
  const current = [asset('symbol-a', 'SYMBOL')]
  const tenantAssets = [asset('screen-1', 'SCREEN'), asset('symbol-z', 'SYMBOL'), asset('symbol-b', 'SYMBOL')]
  assert.deepEqual(apiLibraryAssets(current, tenantAssets).map((item) => item.code), ['screen-1', 'symbol-z', 'symbol-b'])
})

test('apiLibraryAssets：缓存为空时等价于原样接受租户资产', () => {
  const tenantAssets = [asset('screen-1', 'SCREEN'), asset('api-1', 'API')]
  assert.deepEqual(apiLibraryAssets([], tenantAssets).map((item) => item.code), ['screen-1', 'api-1'])
})

test('事故负样本：缓存为空时用旧公式回写，图元会被全部丢掉', () => {
  // 页面刚打开的那一刻：缓存里还没有图元，而全局图元库交上来的清单里有 579 个。
  // 修复前这里写的是 `applyScadaAssets(mergeGlobalSymbols(next, 缓存里的图元))` ——
  // `mergeGlobalSymbols` 先把 `next` 里的 SYMBOL 过滤掉，再拼上空的缓存，
  // 于是整库图元归零，左侧分栏显示「（空）」（右侧卡片走另一条数据源，看起来正常）。
  const cold = [asset('screen-1', 'SCREEN'), asset('symbol-1', 'SYMBOL'), asset('symbol-2', 'SYMBOL')]
  const legacy = mergeGlobalSymbols(cold, [])
  assert.deepEqual(legacy.map((item) => item.code), ['screen-1'])
  // 同样的输入走现在的实现，一个图元都不许丢。
  assert.deepEqual(apiLibraryAssets([], cold).map((item) => item.code), ['screen-1', 'symbol-1', 'symbol-2'])
})
