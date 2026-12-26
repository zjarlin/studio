/** 内容哈希 URL 可以长期缓存；传输层再按 Accept-Encoding 压缩。 */
export const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable'

/** 静态压缩结果一定是 ArrayBuffer 支撑的视图：`Response` 只接受这种 body。 */
export type EncodedBody = Uint8Array<ArrayBuffer>

const compressed = new Map<string, EncodedBody>()
const COMPRESS_MIN = 2048
const CACHE_LIMIT = 24

function acceptsEncoding(value: string, coding: 'zstd' | 'gzip'): boolean {
  return value.split(',').some((part) => {
    const [name, ...params] = part.trim().toLowerCase().split(';')
    if (name !== coding && name !== '*') return false
    const quality = params.find((param) => param.trim().startsWith('q='))
    return quality === undefined || Number(quality.split('=')[1]) > 0
  })
}

export function negotiateEncoding(accept: string | null): 'zstd' | 'gzip' | '' {
  const value = accept ?? ''
  if (acceptsEncoding(value, 'zstd')) return 'zstd'
  if (acceptsEncoding(value, 'gzip')) return 'gzip'
  return ''
}

export async function encodeImmutable(
  bytes: EncodedBody,
  accept: string | null,
  cacheKey: string,
): Promise<{ body: EncodedBody, encoding?: 'zstd' | 'gzip' }> {
  const encoding = negotiateEncoding(accept)
  if (!encoding || bytes.byteLength < COMPRESS_MIN) return { body: bytes }
  const key = `${encoding}:${cacheKey}:${bytes.byteLength}`
  const hit = compressed.get(key)
  if (hit) return { body: hit, encoding }
  const next = encoding === 'zstd'
    ? new Uint8Array(await Bun.zstdCompress(bytes))
    : Bun.gzipSync(bytes)
  if (next.byteLength >= bytes.byteLength) return { body: bytes }
  compressed.set(key, next)
  while (compressed.size > CACHE_LIMIT) {
    const oldest = compressed.keys().next().value
    if (oldest === undefined) break
    compressed.delete(oldest)
  }
  return { body: next, encoding }
}

export function immutableHeaders(base: Record<string, string>, encoding?: 'zstd' | 'gzip'): Headers {
  const headers = new Headers(base)
  headers.set('Cache-Control', IMMUTABLE_CACHE)
  headers.set('X-Content-Type-Options', 'nosniff')
  if (encoding) {
    headers.set('Content-Encoding', encoding)
    headers.set('Vary', 'Accept-Encoding')
  }
  return headers
}

const DYNAMIC_COMPRESS_MIN = 2048

/**
 * 压缩一次性的 API 响应。与 `encodeImmutable` 不同，这里不缓存正文：
 * 同一 URL 可能因租户、权限或 revision 返回不同数据，缓存可能跨请求串数据。
 * 响应头没有长度时先缓冲一次以跳过小响应；大响应随后流式压缩，浏览器按 Accept-Encoding 自动解压。
 */
export async function encodeDynamicResponse(request: Request, response: Response): Promise<Response> {
  const encoding = negotiateEncoding(request.headers.get('accept-encoding'))
  if (!encoding || request.method === 'HEAD' || !response.body) return response
  if ([204, 205, 304].includes(response.status) || response.headers.has('content-encoding')) return response
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
  if (contentType.includes('text/event-stream')) return response
  if (!contentType.includes('json') && !contentType.startsWith('text/')) return response
  const declaredHeader = response.headers.get('content-length')
  let source = response.body
  if (declaredHeader !== null) {
    const declared = Number(declaredHeader)
    if (Number.isFinite(declared) && declared < DYNAMIC_COMPRESS_MIN) return response
  } else {
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.byteLength < DYNAMIC_COMPRESS_MIN) {
      return new Response(bytes, { status: response.status, statusText: response.statusText, headers: response.headers })
    }
    source = new Response(bytes).body!
  }
  const headers = new Headers(response.headers)
  headers.delete('content-length')
  headers.delete('etag')
  headers.set('Content-Encoding', encoding)
  const vary = headers.get('vary')
  if (!vary) headers.set('Vary', 'Accept-Encoding')
  else if (!vary.toLowerCase().split(',').map((item) => item.trim()).includes('accept-encoding')) {
    headers.set('Vary', `${vary}, Accept-Encoding`)
  }
  const compressed = source.pipeThrough(new CompressionStream(encoding as CompressionFormat))
  return new Response(compressed, { status: response.status, statusText: response.statusText, headers })
}
