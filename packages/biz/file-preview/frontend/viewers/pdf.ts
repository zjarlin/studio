/**
 * PDF：PDF.js 在主线程解析（"fake worker" 模式）。
 *
 * ## 为什么不建独立 Worker
 *
 * 打包产物要能挂在任意子路径下，自建 blob Worker 会把 PDF.js 的模块地址重定向；
 * 把官方 worker 包作为普通模块引入并挂到 `globalThis.pdfjsWorker` 后，PDF.js 自动
 * 使用同线程处理器，行为一致且不依赖 `worker-src` 策略（旧插件在 AIO 的沙箱 iframe
 * 上就是这条结论）。
 *
 * ## 渲染是逐页串行的
 *
 * 一次只解一页的 canvas，几十页的文档也不会把内存打满。页码在 `helpers.report`
 * 里滚动更新，用户能看到「正在渲染第 N 页」；渲染中断（换文件 / 卸载）时立即停。
 *
 * ## 与 pdfjs 6 的两处差异
 *
 * - `isEvalSupported` 已从 `DocumentInitParameters` 移除（旧插件的关闭项不再需要）；
 * - `PDFDocumentProxy.destroy()` 也移除了，销毁走 **loadingTask.destroy()**，
 *   它同时回收 worker 与 transport。传进来的字节先 `slice()` 一份 ——
 *   文档注释写明 TypedArray 会被**转移**（原 buffer 置空），不拷贝会让
 *   后续「下载原文件」拿到一份空 buffer。
 */
import type { Viewer } from './contract.ts'

const viewer: Viewer = async (container, file, helpers) => {
  const [pdfjs, pdfjsWorker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs'),
  ])
  // PDF.js 在模块 Worker 不可用时回落到这个全局对象。
  ;(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = pdfjsWorker

  const loadingTask = pdfjs.getDocument({ data: file.bytes.slice() })
  const document_ = await loadingTask.promise

  const wrapper = document.createElement('div')
  wrapper.style.cssText =
    'display:flex;flex-direction:column;align-items:center;gap:12px;padding:16px;background:#eef2f5;min-height:100%'
  container.replaceChildren(wrapper)

  let disposed = false
  const width = Math.min(container.clientWidth - 48 || 900, 1200)
  const scale = Math.max(0.2, width / 794)

  try {
    for (let number = 1; number <= document_.numPages; number += 1) {
      if (disposed || !container.isConnected) break
      helpers.report(`正在渲染第 ${number} / ${document_.numPages} 页`)
      const page = await document_.getPage(number)
      if (disposed || !container.isConnected) break
      const viewport = page.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.floor(viewport.width)
      canvas.height = Math.floor(viewport.height)
      canvas.style.cssText = 'max-width:100%;height:auto;background:#fff;box-shadow:0 1px 4px #0f172a1f'
      const context = canvas.getContext('2d')
      if (context === null) throw new Error('浏览器不支持 canvas 2D 上下文')
      // pdfjs 6 起推荐传 `canvas`；`canvasContext` 是向后兼容入口。
      await page.render({ canvas, canvasContext: context, viewport }).promise
      wrapper.append(canvas)
      if (number === 1) helpers.report(`共 ${document_.numPages} 页`)
    }
  } catch (error) {
    if (disposed) return () => {}
    throw error
  }

  return () => {
    disposed = true
    // 不 `void` 掉：销毁要让 worker 真正退出，返回 Promise 交给宿主 await。
    return loadingTask.destroy()
  }
}

export default viewer
