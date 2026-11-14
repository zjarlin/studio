export interface HomeEntry {
  path: string
  title: string
  description: string
  icon: string
  tone: 'blue' | 'teal' | 'violet'
  action: string
}

export interface WorkspaceTip {
  title: string
  description: string
}

// 对应宿主首页的三张快捷卡片：数据与组件分离，改文案不需要动模板。
export const quickEntries: HomeEntry[] = [
  {
    path: '/system/user',
    title: '用户与权限',
    description: '账号、角色与菜单授权集中配置。',
    icon: 'settings',
    tone: 'blue',
    action: '进入系统'
  },
  {
    path: '/infra/config',
    title: '基础设施',
    description: '参数、文件与运行环境可追溯。',
    icon: 'monitor',
    tone: 'teal',
    action: '查看配置'
  },
  {
    path: '/scada/screen',
    title: '画面工作台',
    description: '用图元拼出工艺画面并接实时数据。',
    icon: 'pulse',
    tone: 'violet',
    action: '打开工作台'
  }
]

export const workspaceTips: WorkspaceTip[] = [
  { title: '导航与页签', description: '侧栏切换功能，页签保留当前上下文。' },
  { title: '图元与画面', description: '选择集或整张画面都能存成图元复用。' },
  { title: '个性化设置', description: '主题、布局与开发者工具按账号保存。' }
]
