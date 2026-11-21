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
    then: [defaultAction('create_alarm'), defaultAction('show_popup')],
    triggerModes: ['SCHEDULE', 'MANUAL'],
    testSamples: []
  }
}

export function defaultAction(id) {
  return {
    id,
    action: id === 'create_alarm' ? 'CREATE_ALARM' : 'SHOW_POPUP',
    params: {
      level: 'NORMAL',
      messageTemplate: '${rootObjectName}满足规则 ${name}，命中 ${matchedCount}/${totalCount}'
    },
    ...(id === 'show_popup'
      ? {
          repeat: {
            total: 3,
            next: 'AFTER_CLOSE',
            delay: 'PT5M',
            counterScope: 'RECIPIENT',
            stopOn: ['RECOVERED', 'PROCESSED', 'RULE_DISABLED'],
            onExhausted: 'WAIT_FOR_NEW_EPISODE',
            recheckBeforeDelivery: true
          }
        }
      : {})
  }
}

export function defaultSimulationRange() {
  const end = new Date()
  const start = new Date(end.getTime() - 2 * 60 * 60 * 1000)
  return [start.toISOString(), end.toISOString()]
}

