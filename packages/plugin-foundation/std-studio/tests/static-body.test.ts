import { describe, expect, test } from 'bun:test'
import {
  encodeDynamicResponse,
  encodeImmutable,
  immutableHeaders,
  negotiateEncoding,
} from '../backend/static-body.ts'

describe('内容哈希静态响应', () => {
  test('优先 zstd，其次 gzip，尊重 q=0', () => {
    expect(negotiateEncoding('gzip, deflate, br, zstd')).toBe('zstd')
    expect(negotiateEncoding('gzip, deflate, br')).toBe('gzip')
    expect(negotiateEncoding('gzip;q=0, zstd;q=0')).toBe('')
    expect(negotiateEncoding('*;q=0.5')).toBe('zstd')
    expect(negotiateEncoding(null)).toBe('')
  })

  test('重复文本会压缩，小响应保持原样', async () => {
    const raw = new TextEncoder().encode('const plugin = "scada";\n'.repeat(400))
    const gzip = await encodeImmutable(raw, 'gzip', 'repeat')
    expect(gzip.encoding).toBe('gzip')
    expect(gzip.body.byteLength).toBeLessThan(raw.byteLength)
    expect(Bun.gunzipSync(gzip.body)).toEqual(raw)
    const again = await encodeImmutable(raw, 'gzip', 'repeat')
    expect(again.body).toBe(gzip.body)

    const tiny = await encodeImmutable(new Uint8Array([1, 2, 3]), 'gzip', 'tiny')
    expect(tiny.encoding).toBeUndefined()
    expect(tiny.body).toEqual(new Uint8Array([1, 2, 3]))
  })

  test('压缩响应带上不可变缓存和 Vary', () => {
    const headers = immutableHeaders({ 'Content-Type': 'text/javascript' }, 'zstd')
    expect(headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable')
    expect(headers.get('Content-Encoding')).toBe('zstd')
    expect(headers.get('Vary')).toBe('Accept-Encoding')
  })
})

describe('一次性 API 响应压缩', () => {
  test('大 JSON 按协商结果流式压缩，保留私有 no-store', async () => {
    const body = JSON.stringify({ assets: 'x'.repeat(5000) })
    const response = new Response(body, {
      headers: {
        'Content-Type': 'application/json;charset=utf-8',
        'Cache-Control': 'private, no-store',
      },
    })
    const request = new Request('http://example.test/api/plugins/state', {
      headers: { 'Accept-Encoding': 'gzip' },
    })
    const encoded = await encodeDynamicResponse(request, response)
    expect(encoded.headers.get('content-encoding')).toBe('gzip')
    expect(encoded.headers.get('vary')).toBe('Accept-Encoding')
    expect(encoded.headers.get('cache-control')).toBe('private, no-store')
    expect(encoded.headers.get('content-length')).toBeNull()
    expect(new TextDecoder().decode(Bun.gunzipSync(new Uint8Array(await encoded.arrayBuffer())))).toBe(body)
  })

  test('声明 zstd 时保持 zstd 编码并可还原原文', async () => {
    const body = JSON.stringify({ assets: 'z'.repeat(3000) })
    const request = new Request('http://example.test/api/plugins/state', {
      headers: { 'Accept-Encoding': 'gzip, zstd' },
    })
    const response = new Response(body, { headers: { 'Content-Type': 'application/json' } })
    const encoded = await encodeDynamicResponse(request, response)
    expect(encoded.headers.get('content-encoding')).toBe('zstd')
    const decoded = Bun.zstdDecompressSync(new Uint8Array(await encoded.arrayBuffer()))
    expect(new TextDecoder().decode(decoded)).toBe(body)
  })

  test('小响应、SSE、已有编码和不接受压缩的请求保持原样', async () => {
    const compressedRequest = new Request('http://example.test', { headers: { 'Accept-Encoding': 'gzip' } })
    const tiny = new Response('{"ok":true}', { headers: { 'Content-Type': 'application/json' } })
    const untouched = await encodeDynamicResponse(compressedRequest, tiny)
    expect(untouched.headers.get('content-encoding')).toBeNull()
    expect(await untouched.text()).toBe('{"ok":true}')

    const sse = new Response('data: {}\n\n', { headers: { 'Content-Type': 'text/event-stream' } })
    expect(await encodeDynamicResponse(compressedRequest, sse)).toBe(sse)

    const already = new Response('x'.repeat(5000), {
      headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'br' },
    })
    expect(await encodeDynamicResponse(compressedRequest, already)).toBe(already)

    const plain = new Request('http://example.test')
    const large = new Response('x'.repeat(5000), { headers: { 'Content-Type': 'application/json' } })
    expect(await encodeDynamicResponse(plain, large)).toBe(large)
  })
})
