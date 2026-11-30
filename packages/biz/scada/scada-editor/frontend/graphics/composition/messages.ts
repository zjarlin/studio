export const compositionMessages = {
  'zh-CN': {
    title: '保存为复合图元',
    selection: '保存所选对象',
    all: '保存整个画面',
    code: '标识（保存后不可修改）',
    codeHint: '填写名称后自动转拼音生成（custom_ 前缀），保存后不可修改',
    name: '名称',
    objects: '包含的对象',
    dependencies: '外部连线可映射为公开端口；其余依赖须明确移除。未处理项会阻止保存，原画面不会改变。',
    ports: '公开端口',
    portsHelp: '选择内部端口并命名。新画面通过这些端口连接复合图元，位置和连接语义随内部端口保留。',
    expose: '公开',
    publicId: '公开端口标识',
    mapped: '已映射为公开端口',
    invalidPorts: '公开端口最多 32 个；标识须唯一，以字母或下划线开头，仅含字母、数字、下划线、短横线，最多 80 位。',
    limitation: '当前仅保存静态组合；公开属性、事件接口映射及私有状态尚未实现。',
    remove: '同意移除此依赖',
    cancel: '取消',
    save: '保存',
    stage: {
      snapshot: '生成快照…',
      upload: '写入中…'
    },
    empty: '请至少选择一个对象',
    unsupported: '请取消选择此对象',
    dependency: {
      runtime: '运行接口尚未接入',
      unsupported: '控制逻辑节点不能作为静态组合保存',
      data: '数据流连接尚未接入',
      external: '连接端点位于选择集外'
    },
    invalid: '名称里没有可转成标识的字母或数字，请填写中文或英文名称',
    missing: '服务端未返回已保存的图元'
  },
  en: {
    title: 'Save as composition',
    selection: 'Save selected objects',
    all: 'Save entire drawing',
    code: 'Code (read-only after save)',
    codeHint: 'Generated from the name as pinyin with a custom_ prefix; not editable after save',
    name: 'Name',
    objects: 'Included objects',
    dependencies:
      'Map external connections to public ports or explicitly remove dependencies. Unresolved items block saving. The source drawing stays unchanged.',
    ports: 'Public ports',
    portsHelp: 'Expose and name internal ports. Other drawings connect through these ports, preserving their position and connection semantics.',
    expose: 'Expose',
    publicId: 'Public port ID',
    mapped: 'Mapped to public port',
    invalidPorts: 'Use up to 32 unique port IDs, starting with a letter or underscore and containing only letters, digits, underscores or hyphens (80 characters maximum).',
    limitation:
      'Static composition only. Public property/event mappings and private state are not implemented.',
    remove: 'Approve removal',
    cancel: 'Cancel',
    save: 'Save',
    stage: {
      snapshot: 'Building snapshot…',
      upload: 'Saving…'
    },
    empty: 'Select at least one object',
    unsupported: 'Deselect this object',
    dependency: {
      runtime: 'Runtime interfaces are not connected',
      unsupported: 'Control logic cannot be saved as a static composition',
      data: 'Data connections are not connected',
      external: 'An endpoint is outside the selection'
    },
    invalid: 'The name has no letters or digits to derive a code from; use a Chinese or English name',
    missing: 'The server did not return the saved symbol'
  }
}
