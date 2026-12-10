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
    case 'CREATE_WORK_ORDER':
      return {
        priority: 'NORMAL',
        title: '${rootObjectName} 待处理告警',
        description: ''
      }
    case 'DEVICE_ACTION':
      return {
        target: '',
        command: 'WRITE_INPUT',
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

export function defaultAction(id) {
  // 新增动作默认用 CREATE_ALARM（唯一完整闭环且按 trigger_source 幂等）。
  // SHOW_POPUP / SEND_NOTIFICATION 已弃用，仅用于回显历史 DSL，不再由默认值工厂产出。
  return {
    id,
    action: 'CREATE_ALARM',
    params: defaultParamsFor('CREATE_ALARM')
  }
}

export function defaultSimulationRange() {
  const end = new Date()
  const start = new Date(end.getTime() - 2 * 60 * 60 * 1000)
  return [start.toISOString(), end.toISOString()]
}

