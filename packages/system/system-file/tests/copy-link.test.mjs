import assert from 'node:assert/strict'
import test from 'node:test'

/**
 * 文件管理页「复制链接」的两条判据。
 *
 * 为什么这两条要单独钉住：它们各自对应一个**已经发生过的**故障，
 * 而且两个都能在「页面看起来正常」的情况下静默通过。
 *
 * 1. 复制出去的必须是有 origin 的绝对地址。`resolveApiFileUrl()` 的返回值是给
 *    `<img src>` 用的相对路径，页内加载没问题；粘到新标签页地址栏时浏览器会把它
 *    当成本站路径以外的搜索词 / 别的主机路径 —— 用户看到的是「复制了但打不开」。
 * 2. 剪贴板不可用时不能假装成功。`navigator.clipboard` 只在安全上下文里存在，
 *    内网 `http://<ip>:<port>/` 打开时它是 `undefined`。
 */

const { absoluteApiFileUrl } = await import('../frontend/file/file-path.ts')

test('复制链接补上 origin：相对路径 → 绝对地址', () => {
  for (const origin of [
    'https://water-treatment.example',
    'http://192.168.31.252:48226',
  ]) {
    assert.equal(
      absoluteApiFileUrl('/infra/file/content/915791557951488', origin),
      `${origin}/admin-api/infra/file/content/915791557951488`,
      `apiBase 为空（同源部署）时也要落到当前 origin：${origin}`,
    )
  }
})

test('已经是绝对地址的内容地址不叠加两个 origin', () => {
  // `resolveApiFileUrl()` 会把任何 `/infra/file/content/{id}` 重写到
  // **本部署**的 apiBase 上（内容端点只由本部署提供，不会来自第三方主机）。
  // 这里要钉的是「只出现一次 origin」，而不是出现两次拼成
  // `https://site.example/https://cdn.example/...`。
  const once = absoluteApiFileUrl(
    'https://cdn.example/admin-api/infra/file/content/1',
    'https://site.example',
  )
  assert.equal(once, 'https://site.example/admin-api/infra/file/content/1')
  assert.equal(once.split('://').length, 2)
})

test('不是内容端点、或没有地址时原样返回，不凭空造 URL', () => {
  assert.equal(absoluteApiFileUrl('', 'https://site.example'), '')
  assert.equal(absoluteApiFileUrl(null, 'https://site.example'), '')
  assert.equal(
    absoluteApiFileUrl('https://cdn.example/some/other/path.png', 'https://site.example'),
    'https://cdn.example/some/other/path.png',
  )
})

/**
 * 非安全上下文里的兜底。
 *
 * 这一段用最小替身而不是 jsdom：要验的只有「`navigator.clipboard` 缺失时会不会
 * 走 `execCommand`、两条都失败时会不会抛」。真浏览器的行为由 `ui` 的浏览器验收覆盖。
 */
test('没有 navigator.clipboard 时兜到 execCommand，不静默成功', async () => {
  const { copyTextToClipboard } = await import('../frontend/file/clipboard.ts')
  const calls = []
  const previousDocument = globalThis.document
  const previousNavigator = globalThis.navigator

  globalThis.document = {
    createElement: () => ({
      value: '',
      readOnly: false,
      style: { cssText: '' },
      select() {},
      setSelectionRange() {},
      remove() {},
    }),
    body: { append() {} },
    execCommand: (command) => {
      calls.push(command)
      return true
    },
  }
  // 非安全上下文：对象在，但没有 writeText 能力时也必须走兜底。
  globalThis.navigator = { clipboard: undefined }
  try {
    await copyTextToClipboard('https://example/file')
    assert.deepEqual(calls, ['copy'])
  } finally {
    globalThis.document = previousDocument
    globalThis.navigator = previousNavigator
  }
})

test('两条路都失败时抛出，让调用方提示「手动复制」而不是弹成功', async () => {
  const { copyTextToClipboard } = await import('../frontend/file/clipboard.ts')
  const previousDocument = globalThis.document
  const previousNavigator = globalThis.navigator

  globalThis.document = {
    createElement: () => ({
      value: '',
      readOnly: false,
      style: { cssText: '' },
      select() {},
      setSelectionRange() {},
      remove() {},
    }),
    body: { append() {} },
    execCommand: () => false,
  }
  globalThis.navigator = { clipboard: undefined }
  try {
    await assert.rejects(() => copyTextToClipboard('https://example/file'), /剪贴板/)
  } finally {
    globalThis.document = previousDocument
    globalThis.navigator = previousNavigator
  }
})
