import test from 'node:test'
import assert from 'node:assert/strict'
import {
  capturePageScreenshot,
  createPageAgentAttachment,
  PageAgentAttachmentError,
  summarizeFile,
  summarizeGlb,
  uploadPageAgentAttachment,
} from '../frontend/components/page-agent/attachments.ts'
import { pageAgentAttachmentPrompt } from '../shared/page-agent-attachments.ts'

function glbFixture() {
  const json = new TextEncoder().encode(
    JSON.stringify({
      asset: { version: '2.0', generator: 'fixture' },
      scenes: [{ name: 'Main' }],
      meshes: [{ name: 'Cabinet' }, { name: 'Door' }],
      materials: [{ name: 'Steel' }],
      animations: [{ name: 'Open' }],
      extensionsUsed: ['KHR_materials_unlit'],
    }),
  )
  const paddedLength = Math.ceil(json.byteLength / 4) * 4
  const bytes = new Uint8Array(20 + paddedLength)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, bytes.byteLength, true)
  view.setUint32(12, paddedLength, true)
  view.setUint32(16, 0x4e4f534a, true)
  bytes.set(json, 20)
  bytes.fill(0x20, 20 + json.byteLength)
  return new File([bytes], 'machine.glb', { type: 'model/gltf-binary' })
}

test('GLB 附件保留文件引用并只解析 JSON 块摘要', async () => {
  const summary = JSON.parse(await summarizeGlb(glbFixture()))
  assert.equal(summary.valid, true)
  assert.equal(summary.version, 2)
  assert.deepEqual(summary.counts, {
    scenes: 1,
    nodes: 0,
    meshes: 2,
    materials: 1,
    textures: 0,
    images: 0,
    animations: 1,
    skins: 0,
    cameras: 0,
  })
  assert.deepEqual(summary.meshNames, ['Cabinet', 'Door'])
  assert.deepEqual(summary.extensionsUsed, ['KHR_materials_unlit'])

  const attachment = await createPageAgentAttachment(glbFixture(), 'glb-1')
  assert.equal(attachment.kind, 'file')
  assert.equal(attachment.mimeType, 'model/gltf-binary')
  assert.match(attachment.summary ?? '', /Cabinet/)
})

test('模型上下文包含附件引用与摘要，但不重复携带图片 Data URL', () => {
  const prompt = pageAgentAttachmentPrompt('看下这个模型', [
    {
      id: 'a1',
      name: 'model<scene>.glb',
      mimeType: 'model/gltf-binary',
      size: 42,
      kind: 'file',
      fileId: '9',
      url: '/infra/file/content/9',
      summary: '{"meshes":2}',
      dataUrl: 'data:image/png;base64,AAAA',
    },
  ])
  assert.match(prompt, /model\\u003cscene\\u003e\.glb/)
  assert.match(prompt, /"fileId": "9"/)
  assert.equal(prompt.includes('data:image'), false)
})

test('文本摘要与普通二进制类型分别按内容和引用处理', async () => {
  const note = new File(['第一行\n第二行'], 'note.txt', { type: 'text/plain' })
  assert.match((await summarizeFile(note)) ?? '', /第一行/)
  const binary = new File([new Uint8Array([0, 1, 2])], 'archive.bin', {
    type: 'application/octet-stream',
  })
  assert.equal(await summarizeFile(binary), undefined)
})

test('文件上传使用平台 upload-with-id 并读取信封内 ID 与 URL', async () => {
  let requested = ''
  let init: RequestInit | undefined
  const result = await uploadPageAgentAttachment(glbFixture(), {
    apiBase: '/admin-api/',
    headers: { Authorization: 'Bearer token' },
    fetchImpl: async (url, options) => {
      requested = String(url)
      init = options
      return Response.json({
        code: 0,
        data: { id: 17, url: '/infra/file/content/17' },
      })
    },
  })
  assert.equal(requested, '/admin-api/infra/file/upload-with-id')
  assert.equal(init?.method, 'POST')
  assert.equal((init?.headers as Record<string, string>).Authorization, 'Bearer token')
  assert.ok(init?.body instanceof FormData)
  assert.deepEqual(result, { fileId: '17', url: '/infra/file/content/17' })
})

test('截图只抓一帧，并在完成后立刻停止全部媒体轨道', async () => {
  const stopped: number[] = []
  const stream = { getTracks: () => [{ stop: () => stopped.push(1) }] }
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { mediaDevices: { getDisplayMedia: async () => stream } },
  })
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement(tag: string) {
        if (tag === 'video') {
          return {
            muted: false,
            playsInline: false,
            srcObject: undefined,
            videoWidth: 1280,
            videoHeight: 720,
            addEventListener(name: string, callback: () => void) {
              if (name === 'loadedmetadata') queueMicrotask(callback)
            },
            play: async () => {},
            pause: () => {},
          }
        }
        return {
          width: 0,
          height: 0,
          getContext: () => ({ drawImage: () => {} }),
          toBlob: (callback: (blob: Blob) => void, type: string) => callback(new Blob(['frame'], { type })),
        }
      },
    },
  })
  try {
    const file = await capturePageScreenshot()
    assert.equal(file.type, 'image/jpeg')
    assert.match(file.name, /^screenshot-.*\.jpg$/)
    assert.equal(stopped.length, 1)
  } finally {
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator)
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument)
    else Reflect.deleteProperty(globalThis, 'document')
  }
})

test('拒绝屏幕共享时返回可翻译的截图错误码', async () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        getDisplayMedia: async () => {
          throw new DOMException('denied', 'NotAllowedError')
        },
      },
    },
  })
  try {
    await assert.rejects(capturePageScreenshot(), (error: unknown) => {
      assert.ok(error instanceof PageAgentAttachmentError)
      assert.equal(error.code, 'screenshot-denied')
      return true
    })
  } finally {
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator)
    else Reflect.deleteProperty(globalThis, 'navigator')
  }
})

test('没有 MIME 的图片文件仍按扩展名生成匹配的视觉 Data URL', async () => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII='
  const originalReader = Object.getOwnPropertyDescriptor(globalThis, 'FileReader')
  Object.defineProperty(globalThis, 'FileReader', {
    configurable: true,
    value: class {
      result: string | null = null
      error: Error | null = null
      onload: (() => void) | null = null
      onerror: (() => void) | null = null

      async readAsDataURL(blob: Blob) {
        const bytes = Buffer.from(await blob.arrayBuffer())
        this.result = `data:application/octet-stream;base64,${bytes.toString('base64')}`
        this.onload?.()
      }
    },
  })
  try {
    const attachment = await createPageAgentAttachment(
      new File([Buffer.from(png, 'base64')], 'clipboard.png', { type: '' }),
      'image-1',
    )
    assert.equal(attachment.mimeType, 'image/png')
    assert.equal(attachment.dataUrl, `data:image/png;base64,${png}`)
  } finally {
    if (originalReader) Object.defineProperty(globalThis, 'FileReader', originalReader)
    else Reflect.deleteProperty(globalThis, 'FileReader')
  }
})
