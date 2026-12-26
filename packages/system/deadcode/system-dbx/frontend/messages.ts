/**
 * SQL 工作台页面的词条。
 *
 * 两条规矩，与其它页面包一致：
 *
 * 1. **两套语言都写全**。`en-US` 不是给「顺便翻一下」用的：它是这套词条的
 *    第二份契约，缺键时 `vue-i18n` 会静默回落成键名本身（页面上显示 `runSql`），
 *    而那在中文界面里根本看不出来。
 * 2. **不写产品名**（`DBX` / `DataGrip` / `Navicat`）。页面上说的事是「执行 SQL」，
 *    换一个编辑器实现这件事不变；上游只在 README 里署一次。
 */
export const messages = {
  'zh-CN': {
    // 页头与左栏
    panelTables: '数据表',
    panelColumns: '列',
    filterTables: '筛选表名',
    refreshTables: '刷新',
    tablesEmpty: '这个连接上没有用户表',
    tablesDenied: '没有读取表清单的权限',
    loadFailed: '加载失败',
    columnName: '列名',
    columnType: '类型',
    columnNullable: '可空',
    columnDefault: '默认值',
    columnKey: '主键',
    yes: '是',
    no: '否',
    selectTable: '在左侧选一张表',
    insertTableName: '把表名插进 SQL',
    generated: '库生成',

    // 编辑器与工具栏
    editorLabel: 'SQL 编辑器',
    editorPlaceholder: '写一条 SQL，Ctrl+Enter 执行',
    run: '执行',
    running: '执行中',
    stop: '放弃等待',
    formatNothing: '格式化只做最基本的缩进，不解析语法',
    clear: '清空',
    limitLabel: '行数上限',
    limitHint: '服务端上界 {max} 行；省略时用默认 {default} 行',
    history: '历史',
    historyEmpty: '还没有执行过的语句',
    historyLoad: '载入这条语句',
    historyClear: '清空历史',
    editorLoadFailed: '编辑器加载失败，已退回纯文本框：{reason}',

    // 结果区
    result: '结果',
    resultEmpty: '还没有执行过语句',
    resultRows: '{rowCount} 行',
    resultAffected: '影响 {affected} 行',
    resultElapsed: '{elapsed} ms',
    resultTruncated: '只取了前 {limit} 行，还有更多行没有取回来',
    resultColumns: '{count} 列',
    nullValue: 'NULL',
    executedSql: '实际执行的语句',
    notices: '提示',

    // 权限与失败
    readOnly: '只读',
    readOnlyHint: '本账号只有读取权限：写语句与结构变更会被拒',
    writeAllowed: '可写入',
    ddlAllowed: '可改结构',
    noPermission: '没有 SQL 工作台的访问权限',
    noPermissionHint: '需要 system:dbx:read 权限点，或一个拥有该权限的角色；请联系管理员分配',
    rejectedTitle: '这条语句被拒绝了（不是你写错了语法）',
    databaseTitle: '数据库报错',
    failureHint: '定位信息',
    failureKindRejected: '判据拒绝',
    failureKindDatabase: '库侧错误',

    // 说明
    duplicateAliasNotice: '结果里有两列同名：驱动按列名取值，同名时后一个会覆盖前一个，所以这两列显示的是同一个值',
    duplicateAliasTitle: '重名列的值取不回来',
    sessionRejectedNotice: '事务 / 挂库 / 赋值形式的 pragma 不随回滚撤销，而这条连接与整个应用共用',
    sharedConnectionNotice: '工作台用的是应用自己那条连接：看到的就是业务库里的数据，写入也是真的写入'
  },
  'en-US': {
    panelTables: 'Tables',
    panelColumns: 'Columns',
    filterTables: 'Filter tables',
    refreshTables: 'Refresh',
    tablesEmpty: 'No user tables on this connection',
    tablesDenied: 'Not permitted to read the table list',
    loadFailed: 'Failed to load',
    columnName: 'Column',
    columnType: 'Type',
    columnNullable: 'Nullable',
    columnDefault: 'Default',
    columnKey: 'Key',
    yes: 'Yes',
    no: 'No',
    selectTable: 'Pick a table on the left',
    insertTableName: 'Insert the table name into the SQL',
    generated: 'Generated',

    editorLabel: 'SQL editor',
    editorPlaceholder: 'Write a statement; Ctrl+Enter runs it',
    run: 'Run',
    running: 'Running',
    stop: 'Stop waiting',
    formatNothing: 'Formatting only re-indents; it does not parse the statement',
    clear: 'Clear',
    limitLabel: 'Row limit',
    limitHint: 'Server caps at {max} rows; omitted means the default {default}',
    history: 'History',
    historyEmpty: 'No statements have run yet',
    historyLoad: 'Load this statement',
    historyClear: 'Clear history',
    editorLoadFailed: 'The editor failed to load; falling back to a plain textarea: {reason}',

    result: 'Result',
    resultEmpty: 'Nothing has run yet',
    resultRows: '{rowCount} rows',
    resultAffected: '{affected} rows affected',
    resultElapsed: '{elapsed} ms',
    resultTruncated: 'Only the first {limit} rows were read; more remain',
    resultColumns: '{count} columns',
    nullValue: 'NULL',
    executedSql: 'Statement actually executed',
    notices: 'Notes',

    readOnly: 'Read-only',
    readOnlyHint: 'This account may only read: writes and schema changes are rejected',
    writeAllowed: 'Can write',
    ddlAllowed: 'Can change schema',
    noPermission: 'No access to the SQL workbench',
    noPermissionHint: 'Requires the system:dbx:read permission, or a role holding it; ask an administrator',
    rejectedTitle: 'The statement was rejected (this is not a syntax error of yours)',
    databaseTitle: 'The database reported an error',
    failureHint: 'Where to look',
    failureKindRejected: 'Rejected',
    failureKindDatabase: 'Database error',

    duplicateAliasNotice: 'Two result columns share a name: the driver reads rows by column name, so the later one wins — these two columns show the same value',
    duplicateAliasTitle: 'Duplicate column names cannot be recovered',
    sessionRejectedNotice: 'Transactions / ATTACH / assignment-style pragmas do not roll back, and this connection is shared with the whole application',
    sharedConnectionNotice: 'The workbench uses the application\'s own connection: you see the real data, and writes really write'
  }
} as const
