/**
 * 规则文案的两种来源：
 * - 模板：`${rootObjectName}` / 事实码插值；
 * - TypeScript 回调：datas 读取同一批事实，返回最终文案。
 *
 * 回调用 Bun.Transpiler + data URL 真实执行，不是正则替换的假实现。
 */
import { describe, expect, test } from 'bun:test'
import { renderActionMessage, validateMessageScript } from '../backend/service/rule-message.ts'

const context = { rootObjectId: '2001', rootObjectName: '1号反应池' }
const facts = {
  'device.telemetry.temperature': 95,
  matchedCount: 3,
  totalCount: 5,
  matchRatio: 0.6,
}
const rule = { ruleCode: 'pool_temp_high', ruleName: '反应池温度过高' }

describe('规则文案：模板与 TypeScript 回调', () => {
  test('模板模式继续按 ${变量} 插值', async () => {
    const result = await renderActionMessage({
      messageTemplate: '${rootObjectName}温度 ${device.telemetry.temperature}，命中 ${matchedCount}/${totalCount}',
    }, context, facts, rule)
    expect(result).toEqual({ text: '1号反应池温度 95，命中 3/5' })
  })

  test('SCRIPT 模式执行 export default 回调，datas 同时提供 facts 与展开事实', async () => {
    const script = [
      'export default (datas: RuleMessageDatas): string => {',
      '  return `${datas.rootObjectName}温度 ${datas.facts["device.telemetry.temperature"]}，规则 ${datas.ruleName}`',
      '}',
    ].join('\n')
    const result = await renderActionMessage({
      messageMode: 'SCRIPT',
      messageScript: script,
      messageTemplate: '不会用到',
    }, context, facts, rule)
    expect(result).toEqual({ text: '1号反应池温度 95，规则 反应池温度过高' })
  })

  test('SCRIPT 模式也接受 export function render(datas)', async () => {
    const result = await renderActionMessage({
      messageMode: 'SCRIPT',
      messageScript: 'export function render(datas: RuleMessageDatas) { return `命中 ${datas.matchedCount}/${datas.totalCount}` }',
    }, context, facts, rule)
    expect(result).toEqual({ text: '命中 3/5' })
  })

  test('回调抛错时回退模板，并带回错误原因', async () => {
    const result = await renderActionMessage({
      messageMode: 'SCRIPT',
      messageScript: 'export default () => { throw new Error("boom") }',
      messageTemplate: '${rootObjectName}兜底文案',
    }, context, facts, rule)
    expect(result.text).toBe('1号反应池兜底文案')
    expect(result.scriptError).toContain('boom')
    expect(result.scriptError).toContain('已回退模板')
  })

  test('保存前校验：空源码、无导出、语法错都被拒绝', () => {
    expect(validateMessageScript('')).toContain('不能为空')
    expect(validateMessageScript('const x = 1')).toContain('export default')
    expect(validateMessageScript('export default (')).toContain('编译失败')
    expect(validateMessageScript('export default (datas: RuleMessageDatas) => String(datas.value)')).toBeNull()
    expect(validateMessageScript('export function render(datas: RuleMessageDatas) { return "x" }')).toBeNull()
  })
})
