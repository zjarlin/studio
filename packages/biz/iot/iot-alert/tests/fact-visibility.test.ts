/**
 * 触发条件下拉的可见性回归：作用对象（范围）与事实字段（条件）不能混为一谈。
 */
import { describe, expect, test } from 'bun:test'
import { factLabel, visibleFacts } from '../frontend/views/iot/rule/engine/fact-visibility.ts'
import type {
  RuleCatalogTarget,
  RuleFactDefinition,
  RuleFactSourceDefinition,
} from '../shared/index.ts'

const sources: RuleFactSourceDefinition[] = [
  { code: 'device', name: '设备', description: '', rootFact: 'device', itemFactType: 'device', relationPath: [], aggregateAllowed: true },
  { code: 'product', name: '产品', description: '', rootFact: 'product', itemFactType: 'device', relationPath: ['product'], aggregateAllowed: true },
]

function fact(code: string, sourceType = 'ENTITY_PROPERTY', name = code): RuleFactDefinition {
  return {
    code, name, description: '', dataType: 'STRING', sourceType, rootFact: code.split('.')[0] ?? 'device',
    path: code.split('.'), operators: ['EQ'], aggregatable: false, allowedWindows: [], nullable: true,
    sensitive: false, costLevel: 'LOW', enumValues: [],
  }
}

const facts: RuleFactDefinition[] = [
  fact('device.status'),
  fact('device.code'),
  fact('device.name'),
  fact('device.productId'),
  fact('device.product.name', 'RELATION_PROPERTY', '所属产品名称'),
  fact('device.product.category', 'RELATION_PROPERTY', '所属产品分类'),
  fact('device.telemetry.temperature', 'TELEMETRY', '温度'),
  fact('device.telemetry.pump1.temperature', 'TELEMETRY', '温度'),
  fact('device.event.alarm', 'EVENT', '报警'),
  fact('device.event.alarm.Severity', 'EVENT', '级别'),
  fact('device.event.pump1.fault', 'EVENT', '故障'),
  fact('device.event.pump1.fault.Level', 'EVENT', '等级'),
  fact('device.eventMeta.pump1.fault.sourceChannel', 'EVENT', '来源主题'),
]

const targets: RuleCatalogTarget[] = [
  {
    id: '9001', type: 'device', name: '1号泵',
    properties: [
      'device.telemetry.pump1.temperature',
      'device.event.pump1.fault',
      'device.event.pump1.fault.Level',
      'device.eventMeta.pump1.fault.sourceChannel',
    ],
  },
  { id: '9002', type: 'product', name: 'P-1', properties: ['device.telemetry.temperature', 'device.event.alarm'] },
]

describe('事实字段下拉', () => {
  test('设备来源不混入所属产品名称/分类等产品维度字段', () => {
    const codes = visibleFacts({ facts, sources, currentSource: 'device', catalogTargets: targets, selectedTargets: null })
      .map((item) => item.code)
    expect(codes).not.toContain('device.product.name')
    expect(codes).not.toContain('device.product.category')
  })

  test('未选作用对象时保留身份字段，用于批量筛选', () => {
    const codes = visibleFacts({ facts, sources, currentSource: 'device', catalogTargets: targets, selectedTargets: null })
      .map((item) => item.code)
    expect(codes).toContain('device.code')
    expect(codes).toContain('device.name')
    expect(codes).toContain('device.productId')
  })

  test('选了具体设备后身份字段隐藏，遥测按该对象挂载的属性收窄', () => {
    const codes = visibleFacts({
      facts, sources, currentSource: 'device', catalogTargets: targets,
      selectedTargets: { productIds: [], deviceIds: ['9001'] },
    }).map((item) => item.code)
    expect(codes).not.toContain('device.code')
    expect(codes).not.toContain('device.name')
    expect(codes).not.toContain('device.productId')
    expect(codes).toContain('device.status')
    expect(codes).toContain('device.telemetry.pump1.temperature')
    expect(codes).not.toContain('device.telemetry.temperature')
    expect(codes).toContain('device.event.pump1.fault')
    expect(codes).toContain('device.event.pump1.fault.Level')
    expect(codes).toContain('device.eventMeta.pump1.fault.sourceChannel')
    expect(codes).not.toContain('device.event.alarm')
    expect(codes).not.toContain('device.event.alarm.Severity')
  })

  test('事件事实与遥测一样按所选产品挂载能力收窄', () => {
    const codes = visibleFacts({
      facts, sources, currentSource: 'device', catalogTargets: targets,
      selectedTargets: { productIds: ['9002'], deviceIds: [] },
    }).map((item) => item.code)
    expect(codes).toContain('device.telemetry.temperature')
    expect(codes).toContain('device.event.alarm')
    expect(codes).not.toContain('device.event.pump1.fault')
    expect(codes).not.toContain('device.eventMeta.pump1.fault.sourceChannel')
  })

  test('产品来源保留设备状态供聚合、不混入设备身份字段', () => {
    const codes = visibleFacts({ facts, sources, currentSource: 'product', catalogTargets: targets, selectedTargets: null })
      .map((item) => item.code)
    expect(codes).toContain('device.status')
    expect(codes).toContain('device.telemetry.temperature')
    expect(codes).not.toContain('product.status')
    expect(codes).not.toContain('device.code')
    expect(codes).not.toContain('device.name')
    expect(codes).not.toContain('device.productId')
  })

  test('同名遥测与事件字段显示 identifier 后缀区分', () => {
    expect(factLabel(fact('device.telemetry.pump1.temperature', 'TELEMETRY', '温度'))).toBe('温度（pump1.temperature）')
    expect(factLabel(fact('device.event.pump1.fault', 'EVENT', '故障'))).toBe('故障（pump1.fault）')
    expect(factLabel(fact('device.eventMeta.pump1.fault.sourceChannel', 'EVENT', '来源主题'))).toBe('来源主题（pump1.fault.sourceChannel）')
    expect(factLabel(fact('device.status'))).toBe('device.status')
  })
})
