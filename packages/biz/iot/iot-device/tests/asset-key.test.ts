import { describe, expect, test } from 'bun:test'
import { DEVICE_TEXT, PRODUCT_TEXT, devicePatch, productPatch } from '../backend/service/grm-asset-write.ts'

/**
 * 产品/设备标识列的**唯一一条**口径：**只透传，不派生**。
 *
 * 历史（P1 那版实现）是「按名称派生 + 租户内加序号去重」，对应 Kotlin 的
 * `uniqueIdentifier()`。本轮改回 JVM 的真实行为：`productKey` / `deviceKey`
 * 就是请求体里那个值，写侧不生成、不改写、不去重 —— 唯一性由库上的唯一索引
 * （`uk_iot_device_device_key ON (tenant_id, device_key)`）兜底，撞了就 409/500，
 * 而不是悄悄改成 `xxx2`。
 *
 * 这条单测守两件事，都是 tsc 抓不到的：
 *
 * 1. 两列**在白名单里**（不在的话请求体里带了也会被静默丢掉 —— 创建出来的行标识为空）；
 * 2. 值**原样透传**，不 trim、不转拼音、不去重。
 */
describe('标识列只透传', () => {
  test('白名单里有这两列', () => {
    expect(PRODUCT_TEXT).toContain('productKey')
    expect(DEVICE_TEXT).toContain('deviceKey')
  })

  test('产品：productKey 原样进 patch', () => {
    expect(productPatch({ id: '1', name: '三相电表', productKey: 'someoneElse' })).toEqual({
      name: '三相电表',
      productKey: 'someoneElse',
    })
  })

  test('设备：deviceKey 原样进 patch', () => {
    expect(devicePatch({ id: '1', name: '1号泵', deviceKey: 'someoneElse' })).toEqual({
      name: '1号泵',
      deviceKey: 'someoneElse',
    })
  })

  test('中文名称不参与派生：标识还是请求体里那个', () => {
    const patch = devicePatch({ id: '1', name: '设备模型', deviceKey: 'my-key' })
    expect(patch.deviceKey).toBe('my-key')
    expect(JSON.stringify(patch)).not.toContain('sheBeiMoXing')
  })

  test('没有提交时不写这一列（不是写空串）', () => {
    expect('productKey' in productPatch({ id: '1', name: 'X' })).toBe(false)
    expect('deviceKey' in devicePatch({ id: '1', name: 'X' })).toBe(false)
  })

  test('显式 null 落 NULL（与其余文本列同一处置）', () => {
    expect(productPatch({ id: '1', productKey: null }).productKey).toBeNull()
  })
})
