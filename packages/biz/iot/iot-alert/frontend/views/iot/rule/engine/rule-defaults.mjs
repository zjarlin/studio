// 初始化阶段会调用默认值工厂，使用可提升的函数声明。
export function defaultRule() {
  return {
    dslVersion: '1.0',
    ruleCode: '',
    name: '',
    description: '',
    scope: { rootFact: 'device', targets: { productIds: [], deviceIds: [] } },
    when: {
      type: 'CONDITION',
      source: 'device',
      predicate: {
        type: 'GROUP',
        groupOperator: 'AND',
        children: [{ type: 'CONDITION', left: '', operator: 'EQ', right: '', values: [] }]
      },
      baseline: null
    },
    then: [defaultAction('create_alarm')],
    triggerModes: ['SCHEDULE', 'MANUAL'],
    testSamples: []
  }
}

export function defaultParamsFor(action) {
  switch (action) {
    case 'CREATE_ALARM':
      return {
        // 告警等级统一到 iot_alert_level 字典值（1 提示 / 3 警告 / 5 错误）
        level: 1,
        // matchedCount / totalCount 只属于聚合规则；默认条件规则若也带它们，会校验
        // 警告并在真实告警正文里留下未替换占位符。聚合规则需要时从变量面板显式插入。
        messageTemplate: '${rootObjectName}满足规则 ${ruleName}'
      }
    case 'SHOW_POPUP':
      return {
        // WebSocket 弹窗不落库；等级只决定前端通知的颜色/图标。
        level: 1,
        messageTemplate: '${rootObjectName}满足规则 ${ruleName}'
      }
    case 'DEVICE_ACTION':
      return {
        target: '',
        command: 'WRITE_PROPERTY',
        propertyKey: '',
        methodKey: '',
        value: '',
        requireOnline: true,
        highRisk: true,
        confirmed: false,
        startHour: null,
        endHour: null
      }
    default:
      return {}
  }
}

/**
 * TypeScript 回调的起始代码。datas 的类型由 Monaco 里的 RuleMessageDatas 提供，
 * 服务端执行时也使用同一份 datas 形状（rule-message.ts）。
 */
export function defaultMessageScript() {
  return [
    'export default (datas: RuleMessageDatas): string => {',
    '  return `${datas.rootObjectName}满足规则 ${datas.ruleName}`',
    '}',
  ].join('\n')
}

export function defaultAction(id, action = 'CREATE_ALARM') {
  // 编辑器只内置两种动作：CREATE_ALARM（入告警库）与 SHOW_POPUP（WebSocket 弹窗）。
  // 其它类型不从默认值工厂产出，只在历史 DSL 里回显。
  return {
    id,
    action,
    params: defaultParamsFor(action)
  }
}

export function defaultSimulationRange() {
  const end = new Date()
  const start = new Date(end.getTime() - 2 * 60 * 60 * 1000)
  return [start.toISOString(), end.toISOString()]
}

