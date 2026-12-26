// 打开源码：路径换算、工程深链、主位置选择。
// 纯函数，不读浏览器，也不读文件系统。
import test from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import {
  choosePrimaryLocation,
  formatLocation,
  parseLocation,
  repoRelativeFromInspector,
  type SourceLocation,
} from '../frontend/location.ts'
import {
  editorFolderUrl,
  editorLinkId,
  editorLinkUrl,
  isEditorProtocolBase,
  orderEditorLinks,
  remoteFromBase,
  type EditorLink,
} from '../frontend/browser.ts'

const ROOT = '/opt/proj'
const segment = fc.stringMatching(/^[a-z][a-z0-9]{0,6}$/)
const relFile = fc
  .array(segment, { minLength: 1, maxLength: 4 })
  .map((parts) => `${parts.join('/')}.vue`)

test('空 viteBase 不再加前缀；查询串和哈希被剥掉', () => {
  fc.assert(
    fc.property(relFile, fc.constantFrom('', '?t=1', '#L2'), (file, suffix) => {
      assert.equal(repoRelativeFromInspector(`${file}${suffix}`, ''), file)
    }),
  )
})

test('非空 viteBase 只加在相对路径前面，点段被折掉', () => {
  fc.assert(
    fc.property(relFile, fc.constantFrom('ui', 'frontend'), (file, base) => {
      assert.equal(repoRelativeFromInspector(file, base), `${base}/${file}`)
      assert.equal(repoRelativeFromInspector(`../pkg/${file}`, base), `pkg/${file}`)
    }),
  )
})

test('绝对路径只在仓库根匹配时剥前缀，仓库外不猜目录', () => {
  fc.assert(
    fc.property(relFile, (file) => {
      assert.equal(repoRelativeFromInspector(`${ROOT}/${file}`, 'ui', ROOT), file)
      const outside = repoRelativeFromInspector(`/var/other/${file}`, 'ui', ROOT)
      assert.equal(outside, `var/other/${file}`)
      assert.equal(outside.startsWith('ui/'), false)
    }),
  )
})

test('空输入和空白返回空串，不抛', () => {
  fc.assert(
    fc.property(fc.constantFrom('', '   ', '\n'), fc.constantFrom('', 'ui'), (file, base) => {
      assert.equal(repoRelativeFromInspector(file, base), '')
    }),
  )
})

test('file:line:column 往返；缺段或非数字行列解析失败', () => {
  fc.assert(
    fc.property(
      relFile,
      fc.integer({ min: 1, max: 4000 }),
      fc.integer({ min: 1, max: 200 }),
      (file, line, column) => {
        const parsed = parseLocation(formatLocation({ file, line, column }))
        assert.deepEqual(parsed, { file, line, column })
      },
    ),
  )
  fc.assert(
    fc.property(
      fc.string({ maxLength: 40 }).filter((text) => !/^.*:\d+:\d+$/.test(text)),
      (text) => {
        assert.equal(parseLocation(text), null)
      },
    ),
  )
  assert.equal(parseLocation(':1:1'), null)
  assert.equal(parseLocation('a.vue:x:1'), null)
})

const links: EditorLink[] = [
  { id: 'local', base: 'vscode://file', root: ROOT },
  { id: 'remote', base: 'vscode://vscode-remote/ssh-remote+macmini', root: ROOT },
]

test('没有记住路径时按声明顺序，第一个就是默认动作', () => {
  assert.equal(orderEditorLinks(links, null)[0]?.id, 'local')
})

test('记住的工程路径排第一，不存在时回落到声明顺序', () => {
  assert.deepEqual(orderEditorLinks(links, 'remote').map((link) => link.id), ['remote', 'local'])
  assert.deepEqual(orderEditorLinks(links, 'gone').map((link) => link.id), ['local', 'remote'])
  assert.deepEqual(orderEditorLinks([], null), [])
})

test('稳定标识优先 id，再退回 label，最后退回 base+root', () => {
  assert.equal(editorLinkId({ id: 'a', base: 'b', root: 'c' }), 'a')
  assert.equal(editorLinkId({ label: 'L', base: 'b', root: 'c' }), 'L')
  assert.equal(editorLinkId({ base: 'vscode://file', root: ROOT }), `vscode://file|${ROOT}`)
})

const local: EditorLink = { base: 'vscode://file', root: ROOT }

test('编辑器自带协议按路径拼接，行列为冒号后缀', () => {
  assert.equal(
    editorLinkUrl(local, { file: 'ui/src/A.vue', line: 12, column: 3 }),
    `vscode://file${ROOT}/ui/src/A.vue:12:3`,
  )
})

test('Remote-SSH 的 base 能取回主机别名', () => {
  const remote: EditorLink = { base: 'vscode://vscode-remote/ssh-remote+okm182', root: ROOT }
  assert.equal(remoteFromBase(remote.base), 'okm182')
  assert.equal(
    editorLinkUrl(remote, { file: 'ui/src/A.vue', line: 1, column: 1 }),
    `vscode://vscode-remote/ssh-remote+okm182${ROOT}/ui/src/A.vue:1:1`,
  )
  assert.equal(remoteFromBase('vscode://zjarlin.zj-opener/open'), undefined)
})

test('编辑器协议与自定义处理器可区分', () => {
  assert.equal(isEditorProtocolBase('vscode://file'), true)
  assert.equal(isEditorProtocolBase('vscode://vscode-remote/ssh-remote+okm182'), true)
  assert.equal(isEditorProtocolBase('editor://open'), false)
})

test('自定义处理器把参数放进查询串；只开工程时不带 file', () => {
  const handler: EditorLink = { base: 'editor://open', root: '/opt/公司的项目/water treatment', remote: 'okm182' }
  const parsed = new URL(editorLinkUrl(handler, { file: 'ui/src/甲.vue', line: 12, column: 3 }))
  assert.equal(parsed.protocol, 'editor:')
  assert.equal(parsed.searchParams.get('root'), '/opt/公司的项目/water treatment')
  assert.equal(parsed.searchParams.get('file'), 'ui/src/甲.vue')
  assert.equal(parsed.searchParams.get('line'), '12')
  assert.equal(parsed.searchParams.get('column'), '3')
  assert.equal(parsed.searchParams.get('remote'), 'okm182')
  const folder = new URL(editorFolderUrl({ base: 'editor://open', root: ROOT }))
  assert.equal(folder.searchParams.get('file'), null)
  assert.equal(folder.searchParams.get('line'), null)
})

test('非法协议基址拼不出可打开的链接', () => {
  assert.throws(() => {
    new URL(editorLinkUrl(
      { base: '::not-a-url', root: ROOT },
      { file: 'a.vue', line: 1, column: 1 },
    ))
  }, TypeError)
})

const opener: EditorLink = { base: 'vscode://zjarlin.zj-opener/open', root: ROOT }

test('扩展处理器链接走查询串，本地路径不带 remote', () => {
  assert.equal(isEditorProtocolBase(opener.base), false)
  const url = editorLinkUrl(opener, { file: 'ui/src/A.vue', line: 12, column: 3 })
  assert.equal(url.startsWith('vscode://zjarlin.zj-opener/open?'), true)
  const parsed = new URL(url)
  assert.equal(parsed.host, 'zjarlin.zj-opener')
  assert.equal(parsed.pathname, '/open')
  assert.equal(parsed.searchParams.get('root'), ROOT)
  assert.equal(parsed.searchParams.get('file'), 'ui/src/A.vue')
  assert.equal(parsed.searchParams.get('remote'), null)
})

test('扩展处理器的 Windows 盘符路径原样保留', () => {
  const win: EditorLink = { base: 'vscode://zjarlin.zj-opener/open', root: 'C:/proj' }
  const parsed = new URL(editorLinkUrl(win, { file: 'ui/src/A.vue', line: 2, column: 1 }))
  assert.equal(parsed.searchParams.get('root'), 'C:/proj')
})

const localFrame = (file: string, name = file.split('/').pop() ?? file) => ({
  file,
  name,
  local: true,
})
const vendorFrame = (file: string, name = 'Vendor') => ({ file, name, local: false })

test('标记文件在组件链中时保留精确行列', () => {
  const marker: SourceLocation = { file: 'ui/src/Page.vue', line: 12, column: 3 }
  const chain = [localFrame('ui/src/Card.vue'), localFrame('ui/src/Page.vue')]
  assert.deepEqual(choosePrimaryLocation(marker, chain), marker)
})

test('宿主标记不在组件链中时，选最内层本地实现，而不是 file:1:1 以外的宿主行', () => {
  const marker: SourceLocation = { file: 'ui/src/layout/Contribution.vue', line: 29, column: 3 }
  const chain = [localFrame('ui/src/device/DevicePage.vue'), localFrame('ui/src/device/DeviceCard.vue')]
  assert.deepEqual(choosePrimaryLocation(marker, chain), {
    file: 'ui/src/device/DevicePage.vue',
    line: 1,
    column: 1,
  })
})

test('node_modules 帧不抢占本地帧；没有本地帧时保留标记或返回 null', () => {
  const marker: SourceLocation = { file: 'ui/src/layout/Contribution.vue', line: 29, column: 3 }
  const mixed = [vendorFrame('node_modules/lib/Table.vue'), localFrame('ui/src/device/DevicePage.vue')]
  assert.equal(choosePrimaryLocation(marker, mixed)?.file, 'ui/src/device/DevicePage.vue')
  assert.deepEqual(choosePrimaryLocation(marker, [vendorFrame('node_modules/lib/Shell.vue')]), marker)
  assert.equal(choosePrimaryLocation(null, []), null)
  assert.equal(choosePrimaryLocation(null, [vendorFrame('node_modules/lib/Table.vue')]), null)
  assert.deepEqual(choosePrimaryLocation(null, mixed), {
    file: 'ui/src/device/DevicePage.vue',
    line: 1,
    column: 1,
  })
})
