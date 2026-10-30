import assert from 'node:assert/strict'
import test from 'node:test'
import {
  isOutdated,
  latestVersions,
  mergeModels,
  modelOptionLabel,
  modelOptionsAfterSearch,
  modelSearchParams,
  withSelectedModels
} from './modelLibrary.mjs'

const meter1 = { id: '1', key: 'meter', version: 1, title: '三相电表' }
const meter2 = { id: '2', key: 'meter', version: 2, title: '三相电表' }
const gateway = { id: '3', key: 'gateway', version: 1, title: '采集网关' }

test('按 id 合并模型版本，后到的内容覆盖先到的且不重复', () => {
  const merged = mergeModels([meter1, gateway], [meter2, { ...meter1, title: '三相电表改名' }])
  assert.deepEqual(
    merged.map((m) => m.id),
    ['1', '3', '2']
  )
  assert.equal(merged[0].title, '三相电表改名')
})

test('合并时补全 id 并忽略没有 id 的脏数据', () => {
  const merged = mergeModels([], [{ key: 'noId' }, { id: 42, key: 'answer' }])
  assert.equal(merged.length, 1)
  assert.equal(merged[0].id, '42')
})

test('最新版本按模型键分别统计，与版本发布顺序无关', () => {
  const latest = latestVersions([meter2, gateway, meter1])
  assert.equal(latest.get('meter'), 2)
  assert.equal(latest.get('gateway'), 1)
})

test('选项文案把非最新版本标为旧版', () => {
  const latest = latestVersions([meter1, meter2])
  assert.equal(modelOptionLabel(meter1, latest), '三相电表 · meter · v1 · 旧版')
  assert.equal(modelOptionLabel(meter2, latest), '三相电表 · meter · v2')
  assert.equal(modelOptionLabel(undefined, latest), '')
})

test('旧版判定按模型键分别比较，缺失数据不算旧版', () => {
  const latest = latestVersions([meter1, meter2, gateway])
  assert.equal(isOutdated(meter1, latest), true)
  assert.equal(isOutdated(meter2, latest), false)
  assert.equal(isOutdated(gateway, latest), false)
  assert.equal(isOutdated(undefined, latest), false)
  assert.equal(isOutdated({ key: 'meter', version: 9 }, latest), false)
})

test('远程搜索去掉首尾空白，空白关键词不发送过滤参数', () => {
  assert.deepEqual(modelSearchParams('  modbus '), {
    keyword: 'modbus',
    limit: 200,
    latestOnly: false
  })
  assert.equal(modelSearchParams('   ').keyword, undefined)
})

test('已选模型即使不在搜索结果里也保留在选项中', () => {
  const options = withSelectedModels([gateway], [meter2])
  assert.deepEqual(
    options.map((m) => m.id),
    ['3', '2']
  )
})

test('搜索只收窄选项池，不会把整个模型库又合并回来', () => {
  // 端上实测的缺陷：把搜索结果合并回 models 后，下拉仍是全库，等于没过滤。
  const options = modelOptionsAfterSearch([gateway], [meter2])
  assert.deepEqual(
    options.map((m) => m.id),
    ['3', '2']
  )
  // 没有任何已选模型时，选项池就是搜索结果本身。
  assert.deepEqual(
    modelOptionsAfterSearch([gateway], []).map((m) => m.id),
    ['3']
  )
  // 服务端返回空（真没有匹配）时也要老实显示空，而不是退回全库。
  assert.deepEqual(modelOptionsAfterSearch([], [meter1]).map((m) => m.id), ['1'])
})
