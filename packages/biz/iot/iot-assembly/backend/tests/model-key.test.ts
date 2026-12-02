import { describe, expect, test } from 'bun:test'
import { modelKeyOf } from '../service/component-catalog-service.ts'

/**
 * 模型键的**候选值**规则（`标题 → 键`）。
 *
 * 修前这个文件钉的是另一条规则：「发布时调用方指明的键在库里已存在就沿用，否则按
 * 标题派生」（`resolvePublishKey`）。真库实测（`:48099`）证明 JVM 没有这条规则：
 * 同一个 `key` 连发两次是 v1/v2，换 `key` 就是另一条模型，标题完全不参与。
 * 所以那条判断整个删掉了，只留「标题 → 候选键」这一个纯函数给前端预填。
 *
 * 现在真正的守点是服务端的 **格式校验**（`MODEL_KEY_PATTERN`，见
 * `publishModel()` 的表）：`""` / `"1"` / `"中"` / `" a"` / `"a/b"` / 129 字符
 * 都是 400 `模型键格式不合法`。这些用例由 `backend-ts/tests` 的对拍覆盖。
 */

describe('标题 → 模型键候选值', () => {
  test('中文标题转拼音 camelCase', () => {
    expect(modelKeyOf('设备模型')).toBe('sheBeiMoXing')
    expect(modelKeyOf('三相电表')).toBe('sanXiangDianBiao')
  })

  test('英文标题只规范大小写，不改词', () => {
    expect(modelKeyOf('power meter')).toBe('powerMeter')
    // 全大写缩写整词转小写（`dN100` 读不出原词），其余词首字母大写。
    expect(modelKeyOf('DN100 水表')).toBe('dn100ShuiBiao')
  })

  test('派生不出标识时给空串（前端据此提示用户自己填）', () => {
    expect(modelKeyOf('')).toBe('')
    expect(modelKeyOf('—— / ——')).toBe('')
  })
})
