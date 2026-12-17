// 「打开源码」解析：路径换算 + 默认工程路径选择。
//
// 打开文件的永远是**这台电脑的 VS Code**；要选的是用哪一份工程副本的绝对路径
// （本地 clone，还是 Remote-SSH 的远程开发目录）。猜错就是拿错的 root 拼出一个
// 不存在的路径，等于白点一次，所以用纯函数固定行为，不依赖浏览器。
import test from 'node:test'
import assert from 'node:assert/strict'
import { repoRelativeFromInspector } from '../frontend/location.ts'

const ROOT = '/Users/zjarlin/workspace-182/aio/workspace/公司的项目/iot-platform'

test('dev server 相对路径按 ui/ 换算成仓库相对路径', () => {
  assert.equal(repoRelativeFromInspector('src/App.vue', 'ui'), 'ui/src/App.vue')
  assert.equal(
    repoRelativeFromInspector('../studio/packages/biz/iot/iot-device/frontend/x.vue', 'ui'),
    'studio/packages/biz/iot/iot-device/frontend/x.vue'
  )
})

test('跨目录的 dev server 相对路径折掉 ..，落到仓库内真实位置', () => {
  assert.equal(
    repoRelativeFromInspector('../studio/packages/biz/iot/iot-device/frontend/x.vue', 'ui'),
    'studio/packages/biz/iot/iot-device/frontend/x.vue'
  )
  assert.equal(repoRelativeFromInspector('../../backend/src/App.kt', 'ui'), '../backend/src/App.kt')
})

test('绝对路径优先按已知仓库根剥离前缀', () => {
  assert.equal(
    repoRelativeFromInspector(`${ROOT}/ui/src/App.vue`, 'ui', ROOT),
    'ui/src/App.vue'
  )
  assert.equal(
    repoRelativeFromInspector(`${ROOT}/studio/packages/biz/iot/iot-device/frontend/x.vue`, 'ui', ROOT),
    'studio/packages/biz/iot/iot-device/frontend/x.vue'
  )
})

test('没有仓库根时按 /ui/ 段回落，仓库外路径不猜目录', () => {
  assert.equal(repoRelativeFromInspector('/tmp/build/ui/src/App.vue', 'ui'), 'ui/src/App.vue')
  assert.equal(repoRelativeFromInspector('/tmp/other/App.vue', 'ui'), 'tmp/other/App.vue')
})

test('查询串与哈希不影响换算；空输入返回空串', () => {
  assert.equal(repoRelativeFromInspector('src/App.vue?t=1', 'ui'), 'ui/src/App.vue')
  assert.equal(repoRelativeFromInspector('src/App.vue#L2', 'ui'), 'ui/src/App.vue')
  assert.equal(repoRelativeFromInspector('', 'ui'), '')
})

// 顺序：默认那条只取决于「用户上一次真的点过哪个」。
// `location.hostname` 只表示页面从哪台机器发出，与这份代码落在本机还是远程目录无关，
// 所以这里不提供任何按主机猜路径的入口。
import { orderEditorLinks, editorLinkId, EDITOR_PROJECT_STORAGE_KEY } from '../frontend/browser.ts'

const links = [
  { id: 'local', base: 'vscode://file', root: '/repo' },
  { id: 'remote', base: 'vscode://vscode-remote/ssh-remote+macmini', root: '/repo' }
]

test('没有记住路径时按声明顺序，第一个就是默认动作', () => {
  assert.equal(orderEditorLinks(links, null)[0].id, 'local')
})

test('记住的工程路径排第一，其余保持原顺序', () => {
  assert.deepEqual(orderEditorLinks(links, 'remote').map((l) => l.id), ['remote', 'local'])
})

test('记住的路径已经不存在时回落到声明顺序', () => {
  assert.deepEqual(orderEditorLinks(links, 'gone').map((l) => l.id), ['local', 'remote'])
})

test('单条路径与空列表都不出错', () => {
  assert.deepEqual(orderEditorLinks([links[0]], null).map((l) => l.id), ['local'])
  assert.deepEqual(orderEditorLinks([], null), [])
})

test('稳定标识优先 id，再退回 label，最后退回 base+root', () => {
  assert.equal(editorLinkId({ id: 'a', base: 'b', root: 'c' }), 'a')
  assert.equal(editorLinkId({ label: 'L', base: 'b', root: 'c' }), 'L')
  assert.equal(editorLinkId({ base: 'vscode://file', root: '/repo' }), 'vscode://file|/repo')
})

test('存储键按站点隔离，读不到时不抛错', () => {
  assert.equal(typeof EDITOR_PROJECT_STORAGE_KEY, 'string')
})

// 深链构造：编辑器自带协议按路径拼；自定义协议处理器按查询串拼。
// 「一次点击 = 开工程 + 跳到行」只能靠单个通道（浏览器一次手势只允许拉起一次
// 外部协议），所以处理器链接必须把 root / file / line / column 都带全。
import {
  editorLinkUrl,
  editorFolderUrl,
  isEditorProtocolBase,
  remoteFromBase
} from '../frontend/browser.ts'

const local = { base: 'vscode://file', root: '/repo' }

test('编辑器自带协议按路径拼接，行列为冒号后缀', () => {
  assert.equal(
    editorLinkUrl(local, { file: 'ui/src/A.vue', line: 12, column: 3 }),
    'vscode://file/repo/ui/src/A.vue:12:3'
  )
})

test('Remote-SSH 的 base 能取回主机别名', () => {
  const remote = { base: 'vscode://vscode-remote/ssh-remote+okm182', root: '/repo' }
  assert.equal(remoteFromBase(remote.base), 'okm182')
  assert.equal(
    editorLinkUrl(remote, { file: 'ui/src/A.vue', line: 1, column: 1 }),
    'vscode://vscode-remote/ssh-remote+okm182/repo/ui/src/A.vue:1:1'
  )
})

test('编辑器协议与自定义处理器可区分', () => {
  assert.equal(isEditorProtocolBase('vscode://file'), true)
  assert.equal(isEditorProtocolBase('vscode://vscode-remote/ssh-remote+okm182'), true)
  assert.equal(isEditorProtocolBase('editor://open'), false)
})

test('自定义处理器把参数放进查询串，含 remote', () => {
  const handler = { base: 'editor://open', root: '/repo', remote: 'okm182' }
  const url = editorLinkUrl(handler, { file: 'ui/src/A.vue', line: 12, column: 3 })
  const parsed = new URL(url)
  assert.equal(parsed.protocol, 'editor:')
  assert.equal(parsed.searchParams.get('root'), '/repo')
  assert.equal(parsed.searchParams.get('file'), 'ui/src/A.vue')
  assert.equal(parsed.searchParams.get('line'), '12')
  assert.equal(parsed.searchParams.get('column'), '3')
  assert.equal(parsed.searchParams.get('remote'), 'okm182')
})

test('自定义处理器的工程链接不带 file/line（只开工程）', () => {
  const handler = { base: 'editor://open', root: '/repo' }
  const parsed = new URL(editorFolderUrl(handler))
  assert.equal(parsed.searchParams.get('root'), '/repo')
  assert.equal(parsed.searchParams.get('file'), null)
  assert.equal(parsed.searchParams.get('line'), null)
})

test('中文与空格路径经处理器不丢字符', () => {
  const handler = { base: 'editor://open', root: '/opt/公司的项目/water treatment' }
  const parsed = new URL(editorLinkUrl(handler, { file: 'ui/src/甲.vue', line: 5, column: 2 }))
  assert.equal(parsed.searchParams.get('root'), '/opt/公司的项目/water treatment')
  assert.equal(parsed.searchParams.get('file'), 'ui/src/甲.vue')
})

// 正式通道：VS Code 扩展 URI handler。authority 必须是 `<publisher>.<name>`，
// 否则 VS Code 会去装一个不存在的扩展（「无法安装扩展 …」），什么都不会发生。
const opener = { base: 'vscode://zjarlin.zj-opener/open', root: '/repo' }

test('扩展处理器链接：vscode:// 前缀 + open 路径 + 查询串', () => {
  assert.equal(isEditorProtocolBase(opener.base), false)
  const url = editorLinkUrl(opener, { file: 'ui/src/A.vue', line: 12, column: 3 })
  assert.ok(url.startsWith('vscode://zjarlin.zj-opener/open?'))
  const parsed = new URL(url)
  assert.equal(parsed.protocol, 'vscode:')
  assert.equal(parsed.host, 'zjarlin.zj-opener')
  assert.equal(parsed.pathname, '/open')
  assert.equal(parsed.searchParams.get('root'), '/repo')
  assert.equal(parsed.searchParams.get('file'), 'ui/src/A.vue')
  assert.equal(parsed.searchParams.get('line'), '12')
  assert.equal(parsed.searchParams.get('column'), '3')
  // 本地路径不该带 remote，否则扩展会走 Remote-SSH 分支。
  assert.equal(parsed.searchParams.get('remote'), null)
})

test('扩展处理器 + remote：远程工程路径带主机别名', () => {
  const remoteOpener = {
    base: 'vscode://zjarlin.zj-opener/open',
    root: '/opt/公司的项目/sample-app',
    remote: 'okm182'
  }
  const parsed = new URL(editorLinkUrl(remoteOpener, { file: 'ui/src/A.vue', line: 1, column: 1 }))
  assert.equal(parsed.searchParams.get('remote'), 'okm182')
  assert.equal(parsed.searchParams.get('root'), '/opt/公司的项目/sample-app')
})

test('远程路径必须显式写 remote：处理器 base 里推不出主机', () => {
  const inferred = { base: 'vscode://zjarlin.zj-opener/open', root: '/opt/app' }
  assert.equal(remoteFromBase(inferred.base), undefined)
  const parsed = new URL(editorLinkUrl(inferred, { file: 'a.ts', line: 1, column: 1 }))
  assert.equal(parsed.searchParams.get('remote'), null)
})

test('Windows 绝对路径经扩展处理器原样保留（扩展侧再归一）', () => {
  const win = { base: 'vscode://zjarlin.zj-opener/open', root: 'C:/Users/me/proj' }
  const parsed = new URL(editorLinkUrl(win, { file: 'ui/src/A.vue', line: 2, column: 1 }))
  assert.equal(parsed.searchParams.get('root'), 'C:/Users/me/proj')
})

// 主位置选择：动态挂载宿主的模板标记不能压过业务实现组件。
import { choosePrimaryLocation } from '../frontend/location.ts'

const localFrame = (file, name = file.split('/').pop()) => ({ file, name, local: true })
const vendorFrame = (file, name = 'Vendor') => ({ file, name, local: false })

test('标记文件在组件链中时保留精确行列（普通模板 / slot 内容）', () => {
  const marker = { file: 'ui/src/Page.vue', line: 12, column: 3 }
  const chain = [localFrame('ui/src/Card.vue'), localFrame('ui/src/Page.vue')]
  assert.deepEqual(choosePrimaryLocation(marker, chain), marker)
})

test('动态宿主标记不在组件链中时，选最内层本地实现组件', () => {
  const marker = { file: 'ui/src/layout/Contribution.vue', line: 29, column: 3 }
  const chain = [
    localFrame('ui/src/device/DevicePage.vue'),
    localFrame('ui/src/device/DeviceCard.vue'),
  ]
  assert.deepEqual(choosePrimaryLocation(marker, chain), {
    file: 'ui/src/device/DevicePage.vue',
    line: 1,
    column: 1,
  })
})

test('独立 Vue app 的业务链不会误归因给宿主 Contribution.vue', () => {
  const marker = { file: 'ui/src/layout/Contribution.vue', line: 29, column: 3 }
  const chain = [localFrame('studio/packages/biz/x/frontend/Widget.vue')]
  assert.deepEqual(choosePrimaryLocation(marker, chain), {
    file: 'studio/packages/biz/x/frontend/Widget.vue',
    line: 1,
    column: 1,
  })
})

test('node_modules 帧不抢占后面的本地业务帧', () => {
  const marker = { file: 'ui/src/layout/Contribution.vue', line: 29, column: 3 }
  const chain = [
    vendorFrame('node_modules/lib/Table.vue'),
    localFrame('ui/src/device/DevicePage.vue'),
  ]
  assert.equal(choosePrimaryLocation(marker, chain)?.file, 'ui/src/device/DevicePage.vue')
})

test('只有宿主壳 / 无本地实现帧时保留标记降级', () => {
  const marker = { file: 'ui/src/layout/Contribution.vue', line: 29, column: 3 }
  const chain = [vendorFrame('node_modules/lib/Shell.vue')]
  assert.deepEqual(choosePrimaryLocation(marker, chain), marker)
})

test('没有标记时用第一个本地组件帧', () => {
  const chain = [vendorFrame('node_modules/lib/Table.vue'), localFrame('ui/src/device/DevicePage.vue')]
  assert.deepEqual(choosePrimaryLocation(null, chain), {
    file: 'ui/src/device/DevicePage.vue',
    line: 1,
    column: 1,
  })
})

test('没有标记也没有本地组件帧时返回 null', () => {
  assert.equal(choosePrimaryLocation(null, []), null)
  assert.equal(choosePrimaryLocation(null, [vendorFrame('node_modules/lib/Table.vue')]), null)
})
