import test from 'node:test'
import assert from 'node:assert/strict'
import { createSourceDrawable } from '../frontend/core/source-drawable.ts'

test('位图来源、文档代数和尺寸预算独立校验，丢弃和成功均关闭位图', () => {
  class Bitmap { width = 40; height = 20; closed = 0; close() { this.closed++ } }
  Object.assign(globalThis, { ImageBitmap: Bitmap })
  const messages: any[] = [], reasons: string[] = []
  const source = { postMessage: (message: any) => messages.push(message) }
  let draws = 0
  const canvas = { width: 0, height: 0, dataset: {} as Record<string, string>, getContext: () => ({ clearRect() {}, drawImage() { draws++ } }) }
  const bridge = createSourceDrawable({
    frame: () => ({ contentWindow: source, clientWidth: 40, clientHeight: 20 }) as any,
    canvas: () => canvas as any, changed: (_, reason) => reasons.push(reason)
  })
  bridge.configure('node', true)
  const generation = messages.at(-1).generation
  const send = (bitmap: Bitmap, target: unknown = source, revision = generation) => {
    bridge.handle('node', { source: target, data: { kind: 'source-bitmap', generation: revision, bitmap } } as any)
  }
  const forged = new Bitmap(); send(forged, {})
  assert.equal(draws, 0); assert.equal(forged.closed, 1)
  const valid = new Bitmap(); send(valid)
  assert.equal(draws, 1); assert.equal(valid.closed, 1)
  bridge.remove('node'); bridge.configure('node', true)
  const stale = new Bitmap(); send(stale)
  assert.equal(draws, 1); assert.equal(stale.closed, 1)
  const oversize = new Bitmap(); oversize.width = 5000
  send(oversize, source, messages.at(-1).generation)
  assert.equal(draws, 1); assert.equal(oversize.closed, 1)
  assert.equal(reasons.at(-1), 'size-budget')
  bridge.remove('node')
  assert.equal(canvas.width, 0); assert.equal(canvas.height, 0)
})
