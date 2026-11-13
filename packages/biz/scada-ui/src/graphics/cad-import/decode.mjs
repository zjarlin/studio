import { CadImportError, MAX_DECODED_CAD_BYTES } from './index.mjs'

// 老版 CAD 的中文按文件声明的代码页解码；新版 UTF-8 不因旧代码页标记而误解码。
export function decodeDxf(bytes) {
  if (bytes.byteLength > MAX_DECODED_CAD_BYTES) {
    throw new CadImportError('fileSize', '解码后的 DXF 超过 64 MiB，请拆分图纸。')
  }
  let text
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    const header = new TextDecoder('ascii').decode(bytes.subarray(0, 65536))
    const codepage = /\$DWGCODEPAGE\s*\r?\n\s*3\s*\r?\n\s*(\S+)/.exec(header)?.[1]
    const encodings = { ANSI_936: 'gbk', ANSI_950: 'big5', ANSI_932: 'shift_jis', ANSI_949: 'euc-kr', ANSI_1252: 'windows-1252' }
    const encoding = encodings[codepage] ?? (/^ANSI_125[0-8]$/.test(codepage ?? '') ? codepage.replace('ANSI_', 'windows-') : null)
    if (!encoding) {
      throw new CadImportError('encoding', `无法识别 CAD 文本编码 ${codepage ?? ''}，请另存为 UTF-8 DXF。`)
    }
    text = new TextDecoder(encoding, { fatal: true }).decode(bytes)
  }
  return text.replace(/\\U\+([0-9a-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
}
