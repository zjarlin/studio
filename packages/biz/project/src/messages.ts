/**
 * 项目选择器的局部词条。
 *
 * 只承载本功能独有的文案（「项目管理」入口）；`scada.selectProject` 等
 * 通用词条仍由宿主 locales 提供，vue-i18n 局部作用域会自动回落到全局。
 */
export const projectMessages = {
  'zh-CN': { manageProjects: '项目管理' },
  en: { manageProjects: 'Manage projects' }
}
