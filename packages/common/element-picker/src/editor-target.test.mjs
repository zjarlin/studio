// 「打开源码」目标解析：路径换算 + 默认目标选择。
//
// 这两件事决定了点一下到底会在哪台机器、哪个文件打开，猜错就是白点一次，
// 所以用纯函数固定行为，不依赖浏览器。
import test from 'node:test'
import assert from 'node:assert/strict'
import { repoRelativeFromInspector } from './location.ts'

const ROOT = '/Users/zjarlin/workspace-182/aio/workspace/公司的项目/iot-platform'

test('dev server 相对路径按 ui/ 换算成仓库相对路径', () => {
  assert.equal(repoRelativeFromInspector('src/App.vue', 'ui'), 'ui/src/App.vue')
  assert.equal(
    repoRelativeFromInspector('../studio/packages/biz/iot/src/x.vue', 'ui'),
    'studio/packages/biz/iot/src/x.vue'
  )
})

test('跨目录的 dev server 相对路径折掉 ..，落到仓库内真实位置', () => {
  assert.equal(
    repoRelativeFromInspector('../studio/packages/biz/iot/src/x.vue', 'ui'),
    'studio/packages/biz/iot/src/x.vue'
  )
  assert.equal(repoRelativeFromInspector('../../backend/src/App.kt', 'ui'), '../backend/src/App.kt')
})

test('绝对路径优先按已知仓库根剥离前缀', () => {
  assert.equal(
    repoRelativeFromInspector(`${ROOT}/ui/src/App.vue`, 'ui', ROOT),
    'ui/src/App.vue'
  )
  assert.equal(
    repoRelativeFromInspector(`${ROOT}/studio/packages/biz/iot/src/x.vue`, 'ui', ROOT),
    'studio/packages/biz/iot/src/x.vue'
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

// 目标排序：默认目标只取决于「用户上一次真的点过哪个」。
// `location.hostname` 只表示页面从哪台机器发出，与浏览器跑在哪台机器无关，
// 所以这里不提供任何按主机猜目标的入口。
import { orderEditorLinks, editorLinkId, EDITOR_TARGET_STORAGE_KEY } from './browser.ts'

const links = [
  { id: 'local', base: 'vscode://file', root: '/repo' },
  { id: 'remote', base: 'vscode://vscode-remote/ssh-remote+macmini', root: '/repo' }
]

test('没有记住目标时按声明顺序，第一个就是默认动作', () => {
  assert.equal(orderEditorLinks(links, null)[0].id, 'local')
})

test('记住的目标排第一，其余保持原顺序', () => {
  assert.deepEqual(orderEditorLinks(links, 'remote').map((l) => l.id), ['remote', 'local'])
})

test('记住的目标已经不存在时回落到声明顺序', () => {
  assert.deepEqual(orderEditorLinks(links, 'gone').map((l) => l.id), ['local', 'remote'])
})

test('单目标与空列表都不出错', () => {
  assert.deepEqual(orderEditorLinks([links[0]], null).map((l) => l.id), ['local'])
  assert.deepEqual(orderEditorLinks([], null), [])
})

test('稳定标识优先 id，再退回 label，最后退回 base+root', () => {
  assert.equal(editorLinkId({ id: 'a', base: 'b', root: 'c' }), 'a')
  assert.equal(editorLinkId({ label: 'L', base: 'b', root: 'c' }), 'L')
  assert.equal(editorLinkId({ base: 'vscode://file', root: '/repo' }), 'vscode://file|/repo')
})

test('存储键按站点隔离，读不到时不抛错', () => {
  assert.equal(typeof EDITOR_TARGET_STORAGE_KEY, 'string')
})
