export const messages = {
  'zh-CN': {
    resource: '数据资源', choose: '请选择数据资源', empty: '暂无可访问的数据资源',
    denied: '没有此操作的权限', failed: '请求失败，请重试', invalid: '资源元数据无效',
    missingId: '记录缺少主键', remove: '确定删除这条记录？', confirm: '确认', cancel: '取消', retry: '重试',
    metadata: '元数据', metadataTitle: '编辑当前页面元数据', metadataMissing: '没有找到当前资源的元数据登记', metadataInvalid: '元数据必须是 JSON 对象', queryFields: '查询条件',
    metadataCodeMismatch: '元数据 code 必须与当前页面资源一致', save: '保存', saved: '元数据已保存',
    registrationTitle: '登记数据表', registrationHint: '选一张表，草案会按表结构算好字段与必填；权限点与菜单留给你填。',
    table: '数据表', columnCount: '列数', keyColumn: '主键', registered: '已登记', registrable: '可登记',
    notRegistrable: '不能登记', code: '资源编码', codeRequired: '资源编码不能为空',
    draft: '登记草案', problems: '问题', definition: '资源定义', register: '登记', unregister: '撤销登记',
    registeredAs: '已登记为', confirmUnregister: '撤销后这张表的数据页会立刻消失（数据不受影响），继续？',
    conflict: '登记失败', registered_done: '登记成功', unregistered_done: '登记已撤销',
    excluded: '自动排除的列', draftFailed: '草案生成失败', loadFailed: '清单加载失败'
  },
  'en-US': {
    resource: 'Data resource', choose: 'Choose a data resource', empty: 'No accessible data resources',
    denied: 'This operation is not permitted', failed: 'Request failed. Please retry.', invalid: 'Invalid resource metadata',
    missingId: 'The record has no primary key', remove: 'Delete this record?', confirm: 'Confirm', cancel: 'Cancel', retry: 'Retry',
    metadata: 'Metadata', metadataTitle: 'Edit page metadata', metadataMissing: 'Metadata registration was not found', metadataInvalid: 'Metadata must be a JSON object', queryFields: 'Query fields',
    metadataCodeMismatch: 'Metadata code must match the current resource', save: 'Save', saved: 'Metadata saved',
    registrationTitle: 'Register a table', registrationHint: 'Pick a table; the draft derives fields and required rules from the schema. Permissions and menu are yours to decide.',
    table: 'Table', columnCount: 'Columns', keyColumn: 'Key', registered: 'Registered', registrable: 'Registrable',
    notRegistrable: 'Not registrable', code: 'Resource code', codeRequired: 'Resource code is required',
    draft: 'Draft', problems: 'Problems', definition: 'Definition', register: 'Register', unregister: 'Unregister',
    registeredAs: 'Registered as', confirmUnregister: 'The data page disappears immediately (data itself is untouched). Continue?',
    conflict: 'Registration failed', registered_done: 'Registered', unregistered_done: 'Registration removed',
    excluded: 'Excluded columns', draftFailed: 'Draft generation failed', loadFailed: 'Failed to load the table list'
  }
}
