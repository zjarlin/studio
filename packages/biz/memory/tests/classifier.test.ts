import { describe, expect, test } from 'bun:test'
import { classify, recallTerms } from '../backend/service/classifier.ts'

/**
 * 对话意图识别。
 *
 * 五条主判据逐字来自旧插件 `service/classifier.rs` 的单测；其余几条是它的判据
 * **边界**（复合句不算查找、带秘密引用不算查找、JSON 一律当保存），因为这两处分叉
 * 的症状最隐蔽：同一条消息在 `/capture` 里被当成「随便聊聊」，在 `/route` 里却被
 * 当成「要找资料」。
 */

describe('classify', () => {
  test('问候 / 查找 / 保存 / 交给模型', () => {
    expect(classify('你好').intent).toBe('greeting')
    expect(classify('查找 Aurora').intent).toBe('recall')
    expect(classify('项目是什么').intent).toBe('recall')
    expect(classify('记住 明天开会').intent).toBe('save')
    expect(classify('分析一下资料').intent).toBe('model')
  })

  test('问候语收尾标点不影响判定', () => {
    // 只去掉**结尾**的标点（旧插件 `trim_end_matches`）：标点前后夹空格就不算问候。
    for (const input of ['你好！', '在吗?', 'Hello~~', '早上好。', ' 嗨！！']) {
      expect(classify(input).intent, input).toBe('greeting')
    }
    expect(classify('早上好 。').intent).toBe('model')
  })

  test('复合句、含标点或过长的问句不当查找', () => {
    expect(classify('查找 Aurora 然后发给我').intent).not.toBe('recall')
    expect(classify('Aurora，是什么').intent).not.toBe('recall')
    expect(classify('查找 ' + 'x'.repeat(200)).intent).not.toBe('recall')
  })

  test('含秘密引用的问句不进查找', () => {
    expect(classify('password: [[secret:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa]]').intent).toBe('save')
    expect(classify('[[secret:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa]] 是什么').intent).not.toBe('recall')
  })

  test('JSON 文本按保存处理', () => {
    expect(classify('{"title":"Aurora"}').intent).toBe('save')
    expect(classify('[{"a":1}]').intent).toBe('save')
  })

  test('查找意图回带主语', () => {
    expect(classify('查找 Aurora').query).toBe('aurora')
    expect(classify('请帮我找一下 Aurora').intent).toBe('recall')
    expect(classify('Where is Aurora').intent).toBe('model')
  })
})

describe('recallTerms', () => {
  test('中文按二元组展开、去停用词、最多 12 个', () => {
    const terms = recallTerms('帮我找回 Aurora 项目的部署脚本密码')
    // 大小写**不归一**：旧插件直接存原文（`words: Vec<String>`），检索侧再按
    // 不区分大小写比较。这一层如果擅自 lower 一次，SQL 的 `LIKE` 就多了一层隐式转换。
    expect(terms).toContain('Aurora')
    expect(terms).toContain('项目')
    expect(terms.length).toBeLessThanOrEqual(12)
    expect(terms).not.toContain('帮我')
    expect(terms).not.toContain('密码')
  })

  test('去重并排序，结果稳定', () => {
    const first = recallTerms('Aurora aurora AURORA')
    const second = recallTerms('Aurora aurora AURORA')
    expect(first).toEqual(second)
    expect(first).toEqual(['AURORA', 'Aurora', 'aurora'])
  })
})
