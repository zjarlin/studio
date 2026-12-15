import { importDxf, inspectDxf, validateCadFile, CadImportError } from './index.mjs'
import { buildCadGraphics } from './blocks.mjs'
import { decodeDxf } from './decode.mjs'

self.onmessage = async ({ data }) => {
  try {
    if (data.kind === 'preview') {
      self.postMessage({ result: importDxf(data.source, { layers: data.layers, viewport: data.viewport }) })
      return
    }
    if (data.kind === 'graphics') {
      self.postMessage({ result: buildCadGraphics(data.source, data.options) })
      return
    }
    validateCadFile({ name: data.name, size: data.buffer.byteLength })
    let bytes = new Uint8Array(data.buffer)
    const dwg = /\.dwg$/i.test(data.name)
    if (dwg) {
      if (!/^AC10\d\d$/.test(new TextDecoder('ascii').decode(bytes.subarray(0, 6)))) {
        throw new CadImportError('invalidDwg', '文件不是有效的 DWG，或文件已损坏。')
      }
      // 只在读取 DWG 时加载 GPL-3.0 LibreDWG；Worker 结束即回收 WASM 内存。
      const [{ LibreDwg, createModule }, { default: wasmUrl }] = await Promise.all([
        import('@mlightcad/libredwg-web'),
        import('@mlightcad/libredwg-web/wasm/libredwg-web.wasm?url')
      ])
      const module = await createModule({ locateFile: () => wasmUrl })
      const decoder = LibreDwg.createByWasmInstance(module)
      bytes = decoder.dwg_write_dxf(data.buffer)
      if (!bytes?.length) {
        throw new CadImportError('invalidDwg', 'DWG 解码失败，请检查文件版本或在 CAD 中修复后重试。')
      }
    }
    const source = decodeDxf(bytes)
    const inspection = inspectDxf(source)
    if (dwg) {
      inspection.warnings.unshift('DWG 已在本机浏览器转换为 DXF；仅导入支持的二维实体，请核对转换说明并保留原始 DWG。')
    }
    self.postMessage({ result: { source, inspection, filename: data.name.replace(/\.dwg$/i, '.dxf') } })
  } catch (error) {
    self.postMessage({ error: { code: error.code ?? 'cadRead', message: error.message ?? String(error) } })
  }
}
