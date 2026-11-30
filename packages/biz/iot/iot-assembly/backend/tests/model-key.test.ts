import { describe, expect, test } from 'bun:test'
import { modelKeyOf, resolvePublishKey } from '../service/component-catalog-service.ts'

/**
 * 物模型发布时「用哪个 model_key」的契约 —— 这里是「标识落库只读」的唯一守点。
 *
 * 两条相反的错法都能让测试变成摆设：
 *
 * 1. **放宽成「客户端给 key 就用 key」**：任何人打 `POST /iot/component/models` 都能写一个
 *    和标题无关的标识，前端那个只读输入框变成纯装饰；
 * 2. **收紧成「永远按标题派生」**：编辑旧模型时改了标题 → 派生出一个新键 → 旧模型的
 *    点位、告警、组态绑定全部留在旧键上，界面上看起来是「模型还在，但点位全空了」。
 *
 * 所以规则只有一句：**调用方指明的键在库里已存在就沿用，否则按标题派生**。
 * 「存在」由 `existingVersion` 查出来（租户内 `MAX(version)`），这一层用纯函数表达。
 */

describe('标题 → 模型标识', () => {
  test('中文标题转拼音 camelCase', () => {
    expect(modelKeyOf('设备模型')).toBe('sheBeiMoXing')
    expect(modelKeyOf('三相电表')).toBe('sanXiangDianBiao')
  })

  test('英文标题只规范大小写，不改词', () => {
    expect(modelKeyOf('power meter')).toBe('powerMeter')
    // 全大写缩写整词转小写（`dN100` 读不出原词），其余词首字母大写。
    expect(modelKeyOf('DN100 水表')).toBe('dn100ShuiBiao')
  })

  test('派生不出标识时给空串，由服务报「请改用中英文名称」', () => {
    expect(modelKeyOf('')).toBe('')
    expect(modelKeyOf('—— / ——')).toBe('')
  })
})

describe('发布时沿用还是派生', () => {
  test('库里有这个键 → 沿用（编辑旧模型：标题可变、键不变）', () => {
    expect(resolvePublishKey('xinBiaoTi', 'oldKey', 3)).toBe('oldKey')
  })

  test('库里没有这个键 → 不采信，按标题派生（等于新建）', () => {
    expect(resolvePublishKey('sheBeiMoXing', 'someoneElsesKey', 0)).toBe('sheBeiMoXing')
  })

  test('客户端没传键 → 按标题派生', () => {
    expect(resolvePublishKey('sheBeiMoXing', '', 0)).toBe('sheBeiMoXing')
  })

  test('键存在但客户端没传：不能沿用一个空键', () => {
    // `requestedLatest` 是查 `requestedKey` 的结果；空键在 `existingVersion()` 里直接返回 0，
    // 这里再守一次，避免将来放宽 `existingVersion` 时把空键当成有效标识写进库。
    expect(resolvePublishKey('sheBeiMoXing', '', 5)).toBe('sheBeiMoXing')
  })
})
