/**
 * 前端公开入口。
 *
 * 只有四类东西可以从这里拿到：组件（首屏面板 / 设置页）、呈现器 SPI、
 * 选择端口与纯函数。实现细节（偏好存储、词条）留在子目录，
 * 别的包按包名引用即可，不需要知道文件在哪。
 */
export { default as CockpitPanel } from './components/cockpit-panel/CockpitPanel.vue'
export { default as CockpitSettings } from './components/cockpit-settings/CockpitSettings.vue'
export { CockpitCanvasContribution } from './canvas/contributions.ts'
export { t as cockpitTranslate, messages as cockpitMessages } from './i18n/index.ts'
export * from '../shared/index.ts'
