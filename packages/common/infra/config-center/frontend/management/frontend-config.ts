/**
 * 配置中心管理页的**展示文案**。
 *
 * 页面文案集中在本文件，不写进 `.vue` 模板；分组名与后端键名分组规则
 * （`config-groups.ts`）分开放，改词条不会牵动分组判据。
 */
export const configCenterText = {
  intro:
    '这里的值优先于 .env。数据库连接在首次连库前仍由 .env / 部署引导；标有「下次启动」的键不会热更新当前进程。',
  searchPlaceholder: '搜索键名或描述',
  groupFilter: '分组筛选',
  allGroups: '全部分组',
  reload: '刷新',
  editing: (key: string) => `正在编辑 ${key}`,
  empty: '没有匹配的配置。',
  bootstrapBadge: '下次启动',
  sensitiveBadge: '敏感值',
  revealValue: '显示值',
  hideValue: '隐藏值',
  groupCount: (count: number) => `${count} 项`,
  summary: (total: number, matched: number, groups: number) =>
    `${total} 项 · ${matched} 项匹配 · ${groups} 组`,
  form: {
    key: '键',
    value: '值',
    description: '描述',
    deletable: '可删除',
    save: '保存',
    cancel: '取消编辑',
    currentGroup: '将归入分组',
  },
  columns: {
    actions: '操作',
    edit: '编辑',
    remove: '删除',
    yes: '是',
    no: '否',
  },
  removePrompt: (key: string) => `确定删除配置 ${key} 吗？`,
  removeTitle: '删除配置',
  saved: '配置已保存',
  removed: '配置已删除',
  loadFailed: '加载配置失败',
  saveFailed: '保存配置失败',
  removeFailed: '删除配置失败',
} as const
