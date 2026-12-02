/**
 * 规则事实/动作目录：`RuleFactCatalog` 的 TS 对应（S3 补全）。
 *
 * JVM 侧由多个 `RuleFactProvider`（ThingModelTelemetryFactProvider 等）在启动期汇总；
 * TS 侧这里只放设备本体静态事实与动作，遥测事实由 `rule-fact-source-loader.ts`
 * 从物模型文档与已观测点位动态补齐，`diagnostics.providers` 按来源如实标注。
 */
import type {
  RuleComparisonOperator,
  RuleFactCatalog,
  RuleFactDefinition,
  RuleFactSourceDefinition,
} from '../../shared/index.ts'
import type { FactCatalogView } from './rule-compiler.ts'

const ALL: readonly RuleComparisonOperator[] = [
  'EQ', 'NE', 'GT', 'GE', 'LT', 'LE', 'IN', 'NOT_IN', 'CONTAINS', 'NOT_CONTAINS', 'IS_NULL', 'IS_NOT_NULL',
]
const NUMERIC: readonly RuleComparisonOperator[] = ['EQ', 'NE', 'GT', 'GE', 'LT', 'LE', 'IN', 'NOT_IN', 'IS_NULL', 'IS_NOT_NULL']

function fact(
  code: string,
  name: string,
  dataType: RuleFactDefinition['dataType'],
  sourceType: string,
  rootFact: string,
  operators: readonly RuleComparisonOperator[],
  extra: Partial<RuleFactDefinition> = {},
): RuleFactDefinition {
  return {
    code,
    name,
    description: `${name}（${rootFact} 事实）`,
    dataType,
    sourceType,
    rootFact,
    path: code.split('.'),
    operators: [...operators],
    aggregatable: true,
    allowedWindows: ['PT5M', 'PT15M', 'PT1H', 'PT6H', 'P1D'],
    nullable: true,
    sensitive: false,
    costLevel: sourceType === 'TELEMETRY' ? 'HIGH' : 'LOW',
    enumValues: dataType === 'ENUM' ? ['ONLINE', 'OFFLINE', 'UNKNOWN'] : [],
    ...extra,
  }
}

const SOURCES: readonly RuleFactSourceDefinition[] = [
  { code: 'device', name: '设备', description: '设备本体与遥测', rootFact: 'device', itemFactType: 'device', relationPath: [], aggregateAllowed: true },
  { code: 'product', name: '产品', description: '同型号产品聚合', rootFact: 'product', itemFactType: 'device', relationPath: ['product'], aggregateAllowed: true },
]

/**
 * 静态基础事实对齐 JVM `RuleFactCatalog` 中设备本体的四项。
 * 不定义 `product.status` 这类没有执行期取值的假事实：产品下设备状态
 * 应通过 `device.status` 配合聚合条件表达。遥测属性一律由
 * `thing-model-telemetry` provider 从物模型文档与已观测点位动态生成。
 */
const FACTS: readonly RuleFactDefinition[] = [
  fact('device.status', '设备状态', 'ENUM', 'ENTITY_PROPERTY', 'device', ALL),
  fact('device.code', '设备编码', 'STRING', 'ENTITY_PROPERTY', 'device', ALL),
  fact('device.name', '设备名称', 'STRING', 'ENTITY_PROPERTY', 'device', ALL),
  fact('device.productId', '产品编号', 'STRING', 'ENTITY_PROPERTY', 'device', ALL),
]

/** 与 JVM `ThingModelTelemetryFactProvider.CODE_PREFIX` 一致。 */
export const TELEMETRY_CODE_PREFIX = 'device.telemetry.'

export const NUMERIC_OPERATORS: readonly RuleComparisonOperator[] = NUMERIC
export const EQUALITY_OPERATORS = ALL

const ACTIONS = [
  { type: 'CREATE_ALARM' as const, name: '创建告警', description: '写入告警记录并按通知策略派发', highRisk: false, supportsRepeat: true, parameterSchema: { messageTemplate: 'string', level: 'string' } },
  { type: 'CREATE_WORK_ORDER' as const, name: '创建工单', description: '生成处置工单', highRisk: false, supportsRepeat: false, parameterSchema: { title: 'string', description: 'string', priority: 'string' } },
  { type: 'DEVICE_ACTION' as const, name: '设备动作', description: '向设备下发控制指令', highRisk: true, supportsRepeat: false, parameterSchema: { target: 'string', command: 'string', value: 'any' } },
  { type: 'SHOW_POPUP' as const, name: '弹窗提醒（历史兼容）', description: '由通知策略承载，不再单独投递', highRisk: false, supportsRepeat: false, parameterSchema: {} },
  { type: 'SEND_NOTIFICATION' as const, name: '发送通知（历史兼容）', description: '由通知策略承载，不再单独投递', highRisk: false, supportsRepeat: false, parameterSchema: {} },
]

export function ruleFactCatalog(): RuleFactCatalog {
  return {
    dslVersion: '1.0',
    sources: SOURCES.map((source) => ({ ...source, relationPath: [...source.relationPath] })),
    facts: FACTS.map((item) => ({ ...item, path: [...item.path], operators: [...item.operators], allowedWindows: [...item.allowedWindows], enumValues: [...item.enumValues] })),
    actions: ACTIONS.map((action) => ({ ...action, parameterSchema: { ...action.parameterSchema } })),
    targets: [],
    diagnostics: {
      providerCount: 3,
      commonFactCount: FACTS.length,
      providerFactCount: 0,
      targetCount: 0,
      providers: [
        {
          domain: 'static-baseline',
          sourceCount: SOURCES.length,
          factCount: FACTS.length,
          actionCount: ACTIONS.length,
          targetCount: 0,
          details: { note: 'TS 静态基础事实：设备本体属性与动作；遥测属性由动态 provider 提供' },
        },
        {
          domain: 'thing-model-telemetry',
          sourceCount: 0,
          factCount: 0,
          actionCount: 0,
          targetCount: 0,
          details: { note: '遥测事实来自 iot_model_document 属性与 iot_aggregate_latest 已观测点位' },
        },
        {
          domain: 'asset-graph',
          sourceCount: 0,
          factCount: 0,
          actionCount: 0,
          targetCount: 0,
          details: { note: '作用对象来自 iot_node + iot_product / iot_device 图节点' },
        },
      ],
    },
    templateVariables: [
      { code: 'rootObjectId', label: '对象编号', description: '触发规则的对象 id', scope: 'CONTEXT' },
      { code: 'rootObjectName', label: '对象名称', description: '触发规则的对象名称', scope: 'CONTEXT' },
      { code: 'ruleCode', label: '规则编码', description: '当前规则编码', scope: 'CONTEXT' },
      { code: 'ruleName', label: '规则名称', description: '当前规则名称', scope: 'CONTEXT' },
      { code: 'matchedCount', label: '命中数', description: '聚合窗口内命中对象数', scope: 'AGGREGATE' },
      { code: 'totalCount', label: '总数', description: '聚合窗口内对象总数', scope: 'AGGREGATE' },
      { code: 'matchRatio', label: '命中比例', description: '命中数 / 总数', scope: 'AGGREGATE' },
    ],
  }
}

/** 给 compiler 用的精简视图（避免它依赖 shared 的完整目录类型）。 */
export function compilerCatalogView(): FactCatalogView {
  return factCatalogView(ruleFactCatalog())
}

/** 把动态目录转成 compiler 视图：validate/publish/run 必须带上真实物模型字段。 */
export function factCatalogView(catalog: RuleFactCatalog): FactCatalogView {
  return {
    dslVersion: catalog.dslVersion,
    facts: catalog.facts,
    sources: catalog.sources,
    actions: catalog.actions.map((action) => action.type),
  }
}
