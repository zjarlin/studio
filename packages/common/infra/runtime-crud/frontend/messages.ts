export const messages = {
  'zh-CN': {
    columns: '表格列', fieldKey: '字段标识', fieldLabel: '显示名称', visible: '显示', order: '顺序', up: '上移', down: '下移',
    resource: '数据资源', choose: '请选择数据资源', empty: '暂无可访问的数据资源',
    splitTitle: '上级分类', splitEmpty: '没有可选的上级',
    splitSearchPlaceholder: '搜索分类或条目', splitSearchEmpty: '没有匹配的分类或条目',
    splitOrphan: '所属分类已不可用',
    denied: '没有此操作的权限', failed: '请求失败，请重试', invalid: '资源元数据无效',
    missingId: '记录缺少主键', remove: '确定删除这条记录？', confirm: '确认', cancel: '取消', retry: '重试',
    testSend: '测试发送', recipient: '收件人', recipientRequired: '请填写收件人',
    templateContent: '模板内容', param: '参数',
    fillExampleAlarm: '填入示例告警',
    authoritativeContentHint: '告警正文由规则的「消息模板」决定：规则消息先渲染成告警内容，渠道模板只做信封。新模板正文请写 ${alarmContent}，设备名/规则名写在规则消息模板里。',
    unresolvedParamsHint: '以下参数未填写，将被渲染为空：',
    testSent: '测试消息已投递', testFailed: '测试投递失败',
    metadata: '元数据', metadataTitle: '编辑当前页面元数据', metadataMissing: '没有找到当前资源的元数据登记', metadataInvalid: '元数据必须是 JSON 对象', queryFields: '查询条件',
    metadataCodeMismatch: '元数据 code 必须与当前页面资源一致', save: '保存', saved: '元数据已保存',
    registrationTitle: '登记数据表',
    // 这句话的任务只有一个：让人第一次打开就知道「登记 = 干了什么」。
    //
    // 改前的写法是「选一张表，草案会按表结构算好字段与必填，并把权限点先填成
    // 『资源编码:动作』的占位；菜单留给你填。」—— 它是给写这个功能的人看的：假设读者
    // 已经知道「草案」「资源编码」「占位」各指什么，而用户第一次打开页面时这三个词一个都
    // 不认识（2026-12-02 实测反馈：看不懂这一页是干嘛的）。而且它描述的是**机制**（草案怎么
    // 算），不是**结果**（我点完之后会得到什么）。
    //
    // 现在的顺序：先说结果（多一个能查能增能改能删的数据页、不用写代码）→ 再说动作
    // （选一行）→ 最后才逐个解释那两个术语（资源编码 = 名字，权限点 = 谁能看谁能改）。
    // 术语不能删：表单上就写着这两个词，不解释等于把它们留在原地。
    registrationHint: '登记，是给库里的一张表自动生成一个能查、能加、能改、能删的数据页，不用写代码。选下方任意一行，页面会照着它的字段生成列表和表单；「资源编码」是这张表在系统里的名字；权限点决定谁能看、谁能改。',
    table: '数据表', columnCount: '列数', keyColumn: '主键', registered: '已登记', registrable: '可登记',
    notRegistrable: '不能登记', code: '资源编码', codeRequired: '资源编码不能为空',
    draft: '登记草案', problems: '问题', definition: '资源定义', register: '登记', unregister: '撤销登记',
    registeredAs: '已登记为', confirmUnregister: '撤销后这张表的数据页会立刻消失（数据不受影响），继续？',
    conflict: '登记失败', registered_done: '登记成功', unregistered_done: '登记已撤销',
    excluded: '自动排除的列', draftFailed: '草案生成失败', loadFailed: '清单加载失败',
    permissions: '权限点（留空 = 不提供该操作）',
    permissionPlaceholder: '留空 = 不提供该操作；例如 {code}:{key}',
    permissionsPartial: '只填了 {keys}：其余操作在页面上不会出现（只读、只写资源都是合法的）',
    permissionsEmptyHint: '四个权限点都空着也能登记，但登记完这张表不会出现在清单与菜单里（metadata 回 403）：`allowed()` 对空串恒假，连超级管理员都不放行。',
    actions: '操作', editRegistration: '改权限点', editingHint: '正在编辑已有登记 {code}：保存只改这份 definition，数据不动。',
    saveRegistration: '保存定义', editing_started: '已读回这份登记，改完点保存', saved_done: '定义已保存'
  },
  'en-US': {
    columns: 'Table columns', fieldKey: 'Field key', fieldLabel: 'Display name', visible: 'Visible', order: 'Order', up: 'Move up', down: 'Move down',
    resource: 'Data resource', choose: 'Choose a data resource', empty: 'No accessible data resources',
    splitTitle: 'Parent', splitEmpty: 'No parent available',
    splitSearchPlaceholder: 'Search categories or entries', splitSearchEmpty: 'No matching category or entry',
    splitOrphan: 'parent unavailable',
    denied: 'This operation is not permitted', failed: 'Request failed. Please retry.', invalid: 'Invalid resource metadata',
    missingId: 'The record has no primary key', remove: 'Delete this record?', confirm: 'Confirm', cancel: 'Cancel', retry: 'Retry',
    testSend: 'Test send', recipient: 'Recipient', recipientRequired: 'Recipient is required',
    templateContent: 'Template content', param: 'Param',
    fillExampleAlarm: 'Fill example alarm',
    authoritativeContentHint: 'The rule message template is the single source of alarm content: it renders first, then the channel template wraps it. Write ${alarmContent} in new templates; put device and rule names in the rule message template.',
    unresolvedParamsHint: 'Unfilled parameters render as empty: ',
    testSent: 'Test message delivered', testFailed: 'Test delivery failed',
    metadata: 'Metadata', metadataTitle: 'Edit page metadata', metadataMissing: 'Metadata registration was not found', metadataInvalid: 'Metadata must be a JSON object', queryFields: 'Query fields',
    metadataCodeMismatch: 'Metadata code must match the current resource', save: 'Save', saved: 'Metadata saved',
    registrationTitle: 'Register a table',
    registrationHint: 'Registering means turning one database table into a data page you can list, create, edit and delete — without writing any code. Pick a table and the page derives its list and form from the columns; then give it a resource code (the name this table goes by inside the application) and fill in the permissions that decide who may read and who may write. Pick any row below to start.',
    table: 'Table', columnCount: 'Columns', keyColumn: 'Key', registered: 'Registered', registrable: 'Registrable',
    notRegistrable: 'Not registrable', code: 'Resource code', codeRequired: 'Resource code is required',
    draft: 'Draft', problems: 'Problems', definition: 'Definition', register: 'Register', unregister: 'Unregister',
    registeredAs: 'Registered as', confirmUnregister: 'The data page disappears immediately (data itself is untouched). Continue?',
    conflict: 'Registration failed', registered_done: 'Registered', unregistered_done: 'Registration removed',
    excluded: 'Excluded columns', draftFailed: 'Draft generation failed', loadFailed: 'Failed to load the table list',
    permissions: 'Permissions (empty = the operation is not offered)',
    permissionPlaceholder: 'Empty = the operation is not offered; e.g. {code}:{key}',
    permissionsPartial: 'Only {keys} are filled: the other operations will not appear on the page (read-only and write-only resources are both valid)',
    permissionsEmptyHint: 'Registering with all four empty is allowed, but the table will not show up in the resource list or the menu (metadata returns 403): allowed() treats an empty string as false even for super admins.',
    actions: 'Actions', editRegistration: 'Edit permissions', editingHint: 'Editing the existing registration {code}: saving only touches this definition, never the data.',
    saveRegistration: 'Save definition', editing_started: 'Registration loaded; edit and save', saved_done: 'Definition saved'
  }
}
