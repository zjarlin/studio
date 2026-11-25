import test from 'node:test'
import assert from 'node:assert/strict'
import { createHtmlApiBridge } from '../frontend/core/html-api-bridge.ts'

test('桥拒绝外部source，取消后删除pending且晚返回不发送成功', async () => {
  const messages: unknown[] = []
  const target = { postMessage: (message: unknown) => messages.push(message) }
  let complete: (value: unknown) => void = () => {}
  let signal: AbortSignal | undefined
  const bridge = createHtmlApiBridge({
    frame: () => ({ contentWindow: target } as unknown as HTMLIFrameElement), enabled: () => true,
    invoke: () => (_code, _variables, input) => { signal = input; return new Promise((resolve) => { complete = resolve }) }
  })
  const request = { kind: 'api-request', requestId: 'one', code: 'read', variables: {} }
  assert.equal(bridge.handle('a', {} as Window, request), false)
  assert.equal(bridge.pendingCount(), 0)
  assert.equal(bridge.handle('a', target as unknown as Window, request), true)
  await Promise.resolve()
  assert.equal(bridge.pendingCount(), 1)
  bridge.cancelNode('a', '身份改变')
  assert.equal(signal?.aborted, true)
  assert.equal(bridge.pendingCount(), 0)
  complete({ late: true })
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(messages.length, 1)
  assert.equal((messages[0] as { ok: boolean }).ok, false)
})

test('Blob保持字节，票据隔离节点且文件名校验后只能保存一次', async () => {
  const messages: Array<{ ok: boolean; value?: Blob; downloadTicket?: string; error?: string }> = []
  const target = { postMessage: (message: typeof messages[number]) => messages.push(message) }
  const bytes = new Uint8Array([0, 255, 7, 128])
  const saved: Array<{ name: string; mime?: string; bytes: number[] }> = []
  const bridge = createHtmlApiBridge({
    frame: () => ({ contentWindow: target }) as unknown as HTMLIFrameElement,
    enabled: () => true, invoke: () => async () => new Blob([bytes], { type: 'application/octet-stream' }),
    saveFile: () => async (blob, name, mime) => { saved.push({ name, mime, bytes: [...new Uint8Array(await blob.arrayBuffer())] }) }
  })
  let sequence = 0
  const send = async (node: string, data: Record<string, unknown>) => {
    bridge.handle(node, target as unknown as Window, { requestId: 'r' + (++sequence), ...data })
    await new Promise(resolve => setTimeout(resolve, 0))
    return messages.at(-1)!
  }
  try {
    const result = await send('a', { kind: 'api-request', code: 'file', variables: {} })
    assert.ok(result.value instanceof Blob)
    assert.deepEqual([...new Uint8Array(await result.value.arrayBuffer())], [...bytes])
    const save = { kind: 'file-save', downloadTicket: result.downloadTicket, fileName: '报表.xlsx', mimeType: 'application/vnd.ms-excel' }
    assert.equal((await send('b', save)).ok, false)
    assert.equal((await send('a', { ...save, fileName: '../报表.xlsx' })).ok, false)
    assert.equal((await send('a', save)).ok, true)
    assert.deepEqual(saved, [{ name: '报表.xlsx', mime: 'application/vnd.ms-excel', bytes: [...bytes] }])
    assert.equal((await send('a', save)).ok, false)
    assert.equal(bridge.downloadCount(), 0)
  } finally { bridge.cancelNode() }
})

test('下载票据数量与字节预算、过期和身份清理均生效', async () => {
  const messages: Array<{ ok: boolean; downloadTicket?: string; error?: string }> = []
  const target = { postMessage: (message: typeof messages[number]) => messages.push(message) }
  let bytes = 1
  const bridge = createHtmlApiBridge({
    frame: () => ({ contentWindow: target }) as unknown as HTMLIFrameElement,
    enabled: () => true, invoke: () => async () => new Blob([new Uint8Array(bytes)]),
    saveFile: () => async () => {}, ticketTimeout: 1000
  })
  let sequence = 0
  const send = async (data: Record<string, unknown>) => {
    bridge.handle('a', target as unknown as Window, { requestId: 'r' + (++sequence), ...data })
    await new Promise(resolve => setTimeout(resolve, 0))
    return messages.at(-1)!
  }
  const request = { kind: 'api-request', code: 'file', variables: {} }
  try {
    for (let index = 0; index < 4; index++) assert.equal((await send(request)).ok, true)
    assert.match((await send(request)).error!, /4份|32 MiB/)
    bridge.cancelNode('a')
    assert.equal(bridge.downloadCount(), 0)
    bytes = 16 * 1024 * 1024 + 1
    assert.match((await send(request)).error!, /16 MiB/)
    bytes = 16 * 1024 * 1024
    assert.equal((await send(request)).ok, true)
    assert.equal((await send(request)).ok, true)
    bytes = 1
    assert.match((await send(request)).error!, /32 MiB/)
    bridge.cancelNode('a')
    const issued = await send(request)
    await new Promise(resolve => setTimeout(resolve, 1100))
    assert.equal(bridge.downloadCount(), 0)
    assert.match((await send({ kind: 'file-save', downloadTicket: issued.downloadTicket, fileName: 'a.bin' })).error!, /过期/)
    const stale = await send(request)
    bridge.cancelNode('a')
    assert.equal((await send({ kind: 'file-save', downloadTicket: stale.downloadTicket, fileName: 'a.bin' })).ok, false)
  } finally { bridge.cancelNode() }
})

test('multipart桥还原有序文件表单且身份取消阻止迟到完成', async () => {
  const messages: Array<{ ok: boolean }> = []
  const target = { postMessage: (message: typeof messages[number]) => messages.push(message) }
  let complete: (value: unknown) => void = () => {}
  let signal: AbortSignal | undefined
  let received: FormData | undefined
  const bridge = createHtmlApiBridge({
    frame: () => ({ contentWindow: target }) as unknown as HTMLIFrameElement,
    enabled: () => true, invoke: () => undefined,
    upload: () => async (_code, form, _variables, currentSignal) => { received = form; signal = currentSignal; return new Promise(resolve => { complete = resolve }) }
  })
  bridge.handle('node', target as unknown as Window, { kind: 'api-upload', requestId: 'u1', code: 'upload', variables: { params: { updateSupport: true } }, entries: [
    { name: 'files', blob: new Blob(['one']), fileName: 'a.txt' }, { name: 'path', value: 'folder/a.txt' }, { name: 'files', blob: new Blob(['two']), fileName: 'b.txt' }
  ] })
  await Promise.resolve()
  assert.deepEqual([...received!.keys()], ['files', 'path', 'files'])
  bridge.cancelNode('node', '身份变化')
  assert.equal(signal?.aborted, true)
  complete({ code: 0, data: 'late' })
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(messages.length, 1)
  assert.equal(messages[0].ok, false)
  assert.equal(bridge.pendingCount(), 0)
})

test('自生成导出保持Blob字节与MIME，拒绝路径、URL、超限及非运行态', async () => {
  const messages: Array<{ ok: boolean; error?: string }> = []
  const target = { postMessage: (message: typeof messages[number]) => messages.push(message) }
  const saved: Array<{ name: string; mime?: string; bytes: number[] }> = []
  let enabled = true
  const bridge = createHtmlApiBridge({
    frame: () => ({ contentWindow: target }) as unknown as HTMLIFrameElement,
    enabled: () => enabled, invoke: () => undefined,
    saveFile: () => async (blob, name, mime) => { saved.push({ name, mime, bytes: [...new Uint8Array(await blob.arrayBuffer())] }) }
  })
  let sequence = 0
  const send = async (data: Record<string, unknown>) => {
    bridge.handle('a', target as unknown as Window, { kind: 'file-export', requestId: 'e' + (++sequence), fileName: '中文.json', ...data })
    await new Promise(resolve => setTimeout(resolve, 0))
    return messages.at(-1)!
  }
  const bytes = [0, 255, 7, 128]
  assert.equal((await send({ blob: new Blob([new Uint8Array(bytes)]), mimeType: 'application/json' })).ok, true)
  assert.deepEqual(saved, [{ name: '中文.json', mime: 'application/json', bytes }])
  for (const data of [{ blob: 'https://example.test/file' }, { blob: new Blob(), fileName: '../file' }, { blob: new Blob(), fileName: 'https://example.test' }, { blob: new Blob(), fileName: '中'.repeat(81) }, { blob: new Blob(), mimeType: 'text/plain\nX:Y' }, { blob: new Blob([new Uint8Array(16 * 1024 * 1024 + 1)]) }]) {
    assert.equal((await send(data)).ok, false)
  }
  enabled = false
  assert.equal((await send({ blob: new Blob(['blocked']) })).ok, false)
  assert.equal(bridge.handle('a', {} as Window, { kind: 'file-export', requestId: 'forged', blob: new Blob() }), false)
  assert.equal(saved.length, 1)
  assert.equal(bridge.exportBytes(), 0)
})

test('导出16MiB边界、32MiB并发、取消/超时与迟到完成均回收额度', async () => {
  const messages: Array<{ ok: boolean; requestId: string; error?: string }> = []
  const target = { postMessage: (message: typeof messages[number]) => messages.push(message) }
  const signals: AbortSignal[] = []
  const completions: Array<() => void> = []
  const bridge = createHtmlApiBridge({
    frame: () => ({ contentWindow: target }) as unknown as HTMLIFrameElement,
    enabled: () => true, invoke: () => undefined, timeout: 100,
    saveFile: () => async (_blob, _name, _mime, signal) => { signals.push(signal); return new Promise<void>(resolve => { completions.push(resolve) }) }
  })
  const send = (id: string, bytes: number) => bridge.handle('a', target as unknown as Window, { kind: 'file-export', requestId: id, blob: new Blob([new Uint8Array(bytes)]), fileName: '文件.bin' })
  send('one', 16 * 1024 * 1024)
  send('two', 16 * 1024 * 1024)
  send('three', 1)
  await Promise.resolve()
  assert.equal(signals.length, 2)
  assert.match(messages.find(message => message.requestId === 'three')!.error!, /32 MiB/)
  assert.equal(bridge.exportBytes(), 32 * 1024 * 1024)
  bridge.cancelNode(undefined, '身份已改变')
  assert.ok(signals.every(signal => signal.aborted))
  assert.equal(bridge.exportBytes(), 0)
  assert.equal(bridge.exportCount(), 0)
  completions.forEach(complete => complete())
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.ok(messages.every(message => !message.ok))
  send('four', 1)
  await new Promise(resolve => setTimeout(resolve, 120))
  assert.equal(bridge.exportBytes(), 0)
  assert.equal(bridge.pendingCount(), 0)
  assert.match(messages.find(message => message.requestId === 'four')!.error!, /超时/)
  send('five', 1)
  await Promise.resolve()
  bridge.handle('a', target as unknown as Window, { kind: 'api-cancel', requestId: 'five' })
  assert.equal(bridge.exportBytes(), 0)
  completions.forEach(complete => complete())
  for (let index = 0; index < 5; index++) send('empty' + index, 0)
  await Promise.resolve()
  assert.equal(bridge.exportCount(), 4)
  assert.match(messages.find(message => message.requestId === 'empty4')!.error!, /4份/)
  bridge.cancelNode()
  assert.equal(bridge.exportCount(), 0)
  completions.forEach(complete => complete())
})
