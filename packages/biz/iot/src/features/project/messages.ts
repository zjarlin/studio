/**
 * 项目选择器的局部词条。
 *
 * 只承载本功能独有的文案；`scada.selectProject` / `scada.projectContextHint` 等
 * 全局词条仍由宿主 locales 提供（vue-i18n 局部作用域会自动回落到全局）。
 * 这样包内自带唯一一份「项目管理」，不用把同一个 key 再抄进宿主 locales。
 */
export const projectMessages = {
  'zh-CN': { manageProjects: '项目管理' },
  en: { manageProjects: 'Manage projects' }
}
