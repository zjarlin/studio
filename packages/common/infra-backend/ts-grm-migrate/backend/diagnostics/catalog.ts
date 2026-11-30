/** 成对的中英诊断模板。路径、SQL、标识符等取值不做翻译。 */
export const diagnostics = {
  exclude_config: {
    en: 'excludeTables must be an array of non-empty glob strings without null bytes, or RegExp objects.',
    'zh-CN': 'excludeTables 必须为 glob 字符串或 RegExp 组成的数组；字符串不能为空或包含空字符。',
  },
  exclude_regex_flags: {
    en: 'excludeTables RegExp {0} must not use stateful g or y flags.',
    'zh-CN': 'excludeTables 中的正则 {0} 不能使用有状态的 g 或 y flags。',
  },
  exclude_glob_negation: {
    en: 'excludeTables glob {0} must not start with !. List excluded patterns directly.',
    'zh-CN': 'excludeTables 中的 glob {0} 不能以 ! 开头，请直接列出需要排除的模式。',
  },
  exclude_glob: {
    en: 'Invalid excludeTables glob {0}: {1}',
    'zh-CN': 'excludeTables 中的 glob {0} 无效：{1}',
  },
  exclude_reference: {
    en: 'Foreign key crosses the managed table boundary: {0} -> {1}. Refusing this operation.',
    'zh-CN': '外键跨越表管理范围：{0} -> {1}。拒绝此操作。',
  },
  structure_table: {
    en: 'special table semantics cannot be synchronized',
    'zh-CN': '无法同步该表的特殊语义',
  },
  structure_column: {
    en: 'generated or hidden columns, or custom collations, cannot be synchronized',
    'zh-CN': '无法同步生成列、隐藏列或自定义排序规则',
  },
  structure_constraint: {
    en: 'unsupported constraint semantics',
    'zh-CN': '无法同步该约束的特殊语义',
  },
  structure_index: {
    en: 'special index cannot be safely modified ({0})',
    'zh-CN': '无法安全修改特殊索引（{0}）',
  },
  structure_deferred_fk: {
    en: 'deferrable foreign keys are unsupported in this dialect',
    'zh-CN': '当前方言不支持同步可延迟外键',
  },

  unsupported_structure: {
    en: 'Unsupported database structure: {0}; {1}. Refusing to change it.',
    'zh-CN': '不支持的数据库结构：{0}；{1}。拒绝修改。',
  },
  ddl_postgres_1: {
    // 上游在这里写「用 tgm resolve --applied 记账」——本仓没有 tgm（它自带的 _migrations
    // 记账表已退役）。手写的那条 SQL 应当**作为一份普通 Flyway 迁移落进
    // backend-ts/migrations/host/postgres/**，由 system-database 执行并记账，
    // 否则它会变成一条「跑过但库里没有记录」的幽灵变更。
    en: 'Changing the identity of existing column {0} requires a hand-written migration: add or drop GENERATED ... AS IDENTITY by hand, then commit it as a Flyway migration under migrations/host/postgres.',
    'zh-CN':
      '修改已有列 {0} 的自增策略需要手写迁移：手动添加或删除 GENERATED ... AS IDENTITY，再按 Flyway 命名提交到 migrations/host/postgres（由迁移引擎执行与记账）。',
  },
  vendor_ts_grm_1: {
    en: 'ts-grm createSchema() did not return structured table definitions (tableDefs is missing). The upstream schema implementation may have changed; check src/vendor/ts-grm.ts.',
    'zh-CN':
      'ts-grm createSchema() 未返回结构化表定义（缺少 tableDefs）。上游的 schema 实现可能已改变，请检查 src/vendor/ts-grm.ts。',
  },
  introspector_postgres_1: {
    en: 'Failed to introspect PostgreSQL schema "{0}": {1}',
    'zh-CN': '读取 PostgreSQL schema "{0}" 失败：{1}',
  },
  schema_adapter_1: {
    en: 'Invalid patch metadata for column {0}.{1}: {2}',
    'zh-CN': '列 {0}.{1} 的补丁元数据无效：{2}',
  },
  schema_adapter_2: {
    en: 'Column {0}.{1} declares both autoIncrement() and default(...); a database-generated column cannot carry an explicit default. Remove one of them.',
    'zh-CN':
      '列 {0}.{1} 同时声明了 autoIncrement() 和 default(...)；由数据库生成值的列不能带有显式默认值。请移除其中一项。',
  },
  schema_adapter_3: { en: 'Unsupported constraint type: {0}', 'zh-CN': '不支持此约束类型：{0}' },
  schema_patches_1: {
    en: 'Failed to read column patch metadata {0}: {1}',
    'zh-CN': '读取列补丁元数据 {0} 失败：{1}',
  },
  schema_patches_2: {
    en: 'Invalid column patch metadata {0}: expected boolean',
    'zh-CN': '列补丁元数据 {0} 无效：需要布尔值',
  },
  schema_patches_3: {
    en: 'Unsupported default value for column {0}.{1}: expected a literal (string / number / boolean / bigint) or an upstream dsl.native.* expression. Other ts-grm expressions are not valid column defaults.',
    'zh-CN':
      '列 {0}.{1} 的默认值不受支持：需要字面量（字符串、数值、布尔值或大整数）或上游 dsl.native.* 表达式。其他 ts-grm 表达式不能用作列默认值。',
  },
  schema_patches_4: {
    en: 'Unsupported dsl.native interpolation for column {0}.{1}: only literals, nested dsl.native expressions and interpolated values can be rendered as a column default.',
    'zh-CN':
      '列 {0}.{1} 的 dsl.native 插值不受支持：只有字面量、嵌套的 dsl.native 表达式和插值值可以渲染为列默认值。',
  },
  schema_patches_5: {
    en: 'Unsupported array interpolation for column {0}.{1}: arrays cannot be rendered as a column default.',
    'zh-CN': '列 {0}.{1} 的数组插值不受支持：数组不能渲染为列默认值。',
  },
  schema_patches_6: {
    en: 'Unsupported interpolated value for column {0}.{1}: only literals, Date and expressions can be rendered as a column default.',
    'zh-CN': '列 {0}.{1} 的插值值不受支持：只有字面量、Date 和表达式可以渲染为列默认值。',
  },
} as const;

export type DiagnosticKey = keyof typeof diagnostics;
