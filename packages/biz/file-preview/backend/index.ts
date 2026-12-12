/**
 * 万能预览的后端出口。页面只依赖 `shared`，不从这里 import。
 */
export { FilePreviewController } from './controller/file-preview-controller.ts'
export { PreviewService, historyIdOf } from './service/preview-service.ts'
export { filePreviewHttpPlugin } from './route.ts'
