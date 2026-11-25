// 「协议接入」功能切片的公开入口（SPI）。
//
// 装配页的「接入」页签复用面板；宿主把文案并进全局 i18n。
// 表单、schema 与纯函数保持私有，调用方只依赖这份导出面。
export { en as ingestionMessagesEn, zhCN as ingestionMessagesZhCN } from './messages.ts'
export { default as ProtocolIngestionPanel } from './ProtocolIngestionPanel.vue'

