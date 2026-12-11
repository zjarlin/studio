import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  ROOT_PARENT_ID,
  isExternalPath,
  isRootParentId,
  menuPathError,
  parentTreeOf,
  resolveParentId
} from '../frontend/views/system/menu/menu-parent.mjs'
import { listToTree } from '@zjarlin/tree-kit/shared'

test('根节点的 null / undefined 一律归一成字符串 "0"', () => {
  assert.equal(ROOT_PARENT_ID, '0')
  assert.equal(resolveParentId(null), '0')
  assert.equal(resolveParentId(undefined), '0')
  assert.equal(resolveParentId(''), '0')
  assert.equal(resolveParentId(0), '0')
  assert.equal(resolveParentId('0'), '0')
})

test('19 位/负号段编号原样保留为字符串，不经过 Number', () => {
  // `simple-list` 下发的就是这一形态；`Number()` 会截掉末几位，
  // 于是「点一个目录」变成「选到隔壁那条」。
  assert.equal(resolveParentId('-88464600172792'), '-88464600172792')
  assert.equal(resolveParentId('-26908571709179'), '-26908571709179')
  assert.equal(resolveParentId('9000000000021'), '9000000000021')
  assert.equal(resolveParentId(5029), '5029')
})

test('isRootParentId 只认根标记的三种来源', () => {
  assert.equal(isRootParentId('0'), true)
  assert.equal(isRootParentId(0), true)
  assert.equal(isRootParentId(null), true)
  assert.equal(isRootParentId(undefined), true)
  assert.equal(isRootParentId('-88464600172792'), false)
  assert.equal(isRootParentId('00'), false)
})

test('根视图 path 以 / 开头可以通过（parent_id NULL 的缺陷回归）', () => {
  // 恢复库 id=5029「告警记录」的 parent_id 是 NULL，读接口返回 parentId: null。
  // 修复前这里返回「路径不能以 / 开头」，改名也保存不了。
  assert.equal(menuPathError({ type: 2, path: '/iot/alert/record', parentId: null }), null)
  assert.equal(menuPathError({ type: 2, path: '/iot/alert/record', parentId: undefined }), null)
  assert.equal(menuPathError({ type: 1, path: '/system', parentId: 0 }), null)
  assert.equal(menuPathError({ type: 1, path: '/system', parentId: '0' }), null)
})

test('根视图 path 不以 / 开头仍然报错', () => {
  assert.equal(menuPathError({ type: 2, path: 'iot/alert', parentId: 0 }), '路径必须以 / 开头')
  assert.equal(menuPathError({ type: 2, path: '', parentId: null }), '路径必须以 / 开头')
})

test('子视图可以是相对路径，也可以是绝对路径（字符串编号与数字编号同结果）', () => {
  // 路由与侧栏都把「以 / 开头」当成绝对地址（`menu-routes.mjs` / `catalog.mjs`），
  // 所以「挂在目录下、地址仍在站点根」是合法形态。旧规则把它判成错误，
  // 导致同步留下的 parent=移动端 + path=/m/me 这一行在表单里连改名都保存不了。
  assert.equal(menuPathError({ type: 2, path: '/iot/alert', parentId: 5029 }), null)
  assert.equal(menuPathError({ type: 2, path: '/iot/alert', parentId: '-88464600172792' }), null)
  assert.equal(menuPathError({ type: 2, path: 'alert', parentId: 5029 }), null)
  assert.equal(menuPathError({ type: 2, path: 'alert', parentId: '-88464600172792' }), null)
})

test('「我的」旧地址挂在「移动端」下也能保存（2026-12-08 截图回归）', () => {
  // 同步按声明把 mobile-me 挂到「移动端」，覆盖又把旧地址 /m/me 保留下来：
  // 这一行在表单里显示「上级视图=移动端、路由地址=/m/me」，旧校验直接报
  // 「路径不能以 / 开头」，改任何字段都存不下来。
  assert.equal(
    menuPathError({ type: 2, path: '/m/me', parentId: '-26908571709179' }),
    null
  )
})

test('外部链接与按钮跳过路径校验', () => {
  assert.equal(menuPathError({ type: 2, path: 'https://example.com', parentId: 5029 }), null)
  assert.equal(menuPathError({ type: 2, path: 'mailto:a@b.c', parentId: 0 }), null)
  assert.equal(menuPathError({ type: 3, path: '/whatever', parentId: 5029 }), null)
  assert.equal(menuPathError({ type: null, path: '/whatever', parentId: null }), null)
})

test('isExternalPath 只认协议前缀', () => {
  assert.equal(isExternalPath('https://a'), true)
  assert.equal(isExternalPath('http://a'), true)
  assert.equal(isExternalPath('mailto:a@b'), true)
  assert.equal(isExternalPath('tel:10086'), true)
  assert.equal(isExternalPath('/iot/alert'), false)
  assert.equal(isExternalPath('iot/alert'), false)
  assert.equal(isExternalPath(null), false)
})

test('上级视图候选树的根键与表单同形（字符串 "0"）', () => {
  // 「点了没反应，还是主类目」是两个断点叠加：
  //   ① setter 只收 number → 任一真实节点被静默丢弃（上面那条用例守着）；
  //   ② 根节点 id 是数字 0 → `el-tree-select` 的 node-key 严格比较匹配不上，
  //      「主类目」回填成空白或退回原值。
  // 这条只管 ②：根键必须是字符串，否则只修 ① 仍然点不动。
  const tree = parentTreeOf([{ id: '-26908571709179', name: '移动端' }])
  assert.equal(tree.length, 1)
  assert.equal(tree[0].id, '0')
  assert.equal(typeof tree[0].id, 'string')
  assert.equal(tree[0].name, '主类目')
  assert.deepEqual(tree[0].children, [{ id: '-26908571709179', name: '移动端' }])
})

test('真实 simple-list 形状：padding 到候选树后，选中的值就是提交的 parentId', () => {
  // 生产库 `/system/menu/simple-list` 的真实形态：id 是十进制字符串（含 15/16 位负号段），
  // parentId 是 `null` 或父编号字符串。整条链路 = listToTree → parentTreeOf → setter。
  const rows = [
    { id: '9000000000020', name: '物联网', parentId: null, parent: undefined },
    { id: '-26908571709179', name: '移动端', parentId: '9000000000020' },
    { id: '-39010077134622', name: '移动端首页', parentId: '-26908571709179' },
    { id: '-88464600172792', name: '修改密码', parentId: '-26908571709179' }
  ]
  const candidates = listToTree(rows)
  const tree = parentTreeOf(candidates)
  // 根键必须是字符串，且恰有一个「主类目」根。
  assert.equal(tree[0].id, '0')
  assert.equal(tree.filter((node) => node.name === '主类目').length, 1)
  // 候选里真实节点的编号一位都不能少。
  // 注意 `parentTreeOf` 只**补**一个根，不重排层级：`物联网` 仍是第一层，
  // `移动端` 是它的子节点。
  const root = tree[0]
  const iot = root.children.find((node) => node.name === '物联网')
  assert.equal(iot?.id, '9000000000020')
  const mobile = iot?.children?.find((node) => node.name === '移动端')
  assert.equal(mobile?.id, '-26908571709179')
  assert.deepEqual(
    mobile?.children?.map((node) => node.id),
    ['-39010077134622', '-88464600172792']
  )
  // 选中「移动端」之后，表单里存的就是它的原样字符串（不经过 Number）。
  const selected = mobile?.id
  assert.equal(resolveParentId(selected), '-26908571709179')
  assert.equal(isRootParentId(selected), false)
  // 选「主类目」则归根。
  assert.equal(resolveParentId(tree[0].id), '0')
  assert.equal(isRootParentId(tree[0].id), true)
})
