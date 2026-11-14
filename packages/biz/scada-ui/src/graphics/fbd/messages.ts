export const fbdMessages = {
  'zh-CN': {
    title: '数据连线',
    from: '计算输出',
    to: '目标对象',
    port: '输入端口',
    connect: '连接',
    remove: '删除连线',
    empty: '请选择',
    hint: '从功能块输出连接到计算输入或图元属性。工艺管线不参与计算，运行时隐藏功能块和数据连线。',
    value: '数值',
    fillFraction: '填充比例（0～1）',
    state: '运行状态（布尔）',
    speed: '转速（r/min）',
    fbd: {
      unknownBlock: '未知功能块',
      invalidConstant: '常量类型不正确',
      bindingConflict: '计算输入与已有数据绑定不能同时使用',
      invalidConnection: '数据连线端口不存在或方向错误',
      useDataConnection: '功能块请使用数据连线',
      typeMismatch: '数据端口类型不匹配',
      duplicateInput: '每个输入端口只能连接一个来源',
      readOnlyOutput: '计算结果不能连接可写输入控件',
      cycle: '数据连线不能形成循环',
      invalidResult: '计算结果无效，请检查除数和上下限'
    }
  },
  en: {
    title: 'Data connections',
    from: 'Block output',
    to: 'Target',
    port: 'Input port',
    connect: 'Connect',
    remove: 'Remove connection',
    empty: 'Select',
    hint: 'Connect block outputs to inputs or display properties. Process pipes do not compute. Blocks and data connections are hidden at runtime.',
    value: 'Value',
    fillFraction: 'Fill fraction (0–1)',
    state: 'Running state (boolean)',
    speed: 'Speed (r/min)',
    fbd: {
      unknownBlock: 'Unknown function block',
      invalidConstant: 'Invalid constant type',
      bindingConflict: 'Computed inputs conflict with an existing data binding',
      invalidConnection: 'Invalid data port or connection direction',
      useDataConnection: 'Use data connections for function blocks',
      typeMismatch: 'Incompatible data types',
      duplicateInput: 'Each input accepts only one connection',
      readOnlyOutput: 'Computed outputs cannot feed writable controls',
      cycle: 'Cyclic data connections are not allowed',
      invalidResult: 'Invalid result; check the divisor and limits'
    }
  }
}
