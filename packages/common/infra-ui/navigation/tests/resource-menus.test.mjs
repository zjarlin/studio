import assert from 'node:assert/strict'
import test from 'node:test'

import {
  flattenMenuRows,
  indexDirectoryPaths,
  normalizeParentPath,
  runtimeResourceMenusOf
} from '../frontend/resource-menus.mjs'

/**
 * 运行期资源拼菜单的判据。
 *
 * 这一组守的是 2026-12-01 那次改动的三条承诺，每一条都对应一个真实缺陷：
 *
 * | 承诺 | 改之前 |
 * | --- | --- |
 * | 父级只认绝对路径 | 按目录**中文名**匹配，管理员改一次名字所有资源掉回缺省目录 |
 * | 同一批资源换顺序拼出同一棵树 | 自建目录的 path 取「第一个遍历到的资源编码」，书签随机失效 |
 * | 缺目录时按路径补占位并告警 | 静默自建，名字取「基础设施」而 path 取资源编码 |
 */

/** 一份真实形状的菜单树：首页 + 系统管理 + 基础设施（`/infra`）。 */
const baseMenus = () => [
  { id: 1, parentId: 0, type: 1, path: '/system', name: '系统管理', icon: 'ep:tools' },
  { id: 2, parentId: 0, type: 1, path: '/infra', name: '基础设施', icon: 'ep:monitor' },
  {
    id: 3,
    parentId: 2,
    type: 2,
    path: 'file',
    name: '文件管理',
    component: 'infra/file/index',
    componentName: 'InfraFile'
  }
]

const resource = (code, menu) => ({ code, label: code, menu })

test('parentPath 归一：只接受绝对路径的单段或多段', () => {
  assert.equal(normalizeParentPath('/infra'), '/infra')
  assert.equal(normalizeParentPath('  /ops/monitor/  '), '/ops/monitor')
  assert.equal(normalizeParentPath('infra'), null)
  assert.equal(normalizeParentPath('/'), null)
  assert.equal(normalizeParentPath('/a//b'), null)
  assert.equal(normalizeParentPath('/a/../b'), null)
  assert.equal(normalizeParentPath('/运维'), null)
  assert.equal(normalizeParentPath(''), null)
  assert.equal(normalizeParentPath(undefined), null)
})

test('挂到已有目录：parentId 是真实目录 id，path 拼成 /infra/<code>', () => {
  const { menus, warnings } = runtimeResourceMenusOf(baseMenus(), [
    resource('iot_maintenance_plan', { name: '保养计划', path: 'maintenance-plan', parentPath: '/infra' })
  ])
  assert.deepEqual(warnings, [])
  const created = menus.at(-1)
  assert.equal(created.id, 'runtime-resource:iot_maintenance_plan')
  assert.equal(created.parentId, 2)
  assert.equal(created.path, 'maintenance-plan')
  assert.equal(created.name, '保养计划')
  assert.equal(created.runtimeResource, 'iot_maintenance_plan')
  assert.equal(created.componentName, 'RuntimeResourcePage')
  assert.equal(created.component, 'resource/index')
  // 侧栏最终 URL 由 `catalog.mjs` 逐级拼：`/infra` + `maintenance-plan`
  assert.equal(indexDirectoryPaths(menus).has('/infra'), true)
})

test('父级是中文名（旧键）时不再匹配：按顶层处理并告警', () => {
  // 这条守的是「名字匹配已整段删除」。旧登记里写 `parent: '基础设施'`，
  // 若仍按名字命中，改名后行为会随名字变化 —— 那正是要消灭的不确定性。
  const { menus, warnings } = runtimeResourceMenusOf(baseMenus(), [
    resource('legacy', { name: '旧登记', path: 'legacy', parent: '基础设施' })
  ])
  const created = menus.at(-1)
  assert.equal(created.parentId, 0)
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /parentPath/)
})

test('目录不存在时按路径补占位目录，路径由登记决定而不是遍历顺序', () => {
  const resources = [
    resource('a', { name: 'A', path: 'a', parentPath: '/ops/monitor' }),
    resource('b', { name: 'B', path: 'b', parentPath: '/ops' })
  ]
  const forward = runtimeResourceMenusOf(baseMenus(), resources)
  const reversed = runtimeResourceMenusOf(baseMenus(), [...resources].reverse())

  const syntheticOf = (result) =>
    result.menus
      .filter((row) => String(row.id).startsWith('runtime-directory:'))
      .map((row) => ({ id: row.id, parentId: row.parentId, name: row.name, path: row.path }))
      .sort((left, right) => String(left.id).localeCompare(String(right.id)))

  // 关键：两条资源遍历顺序相反，产出的占位目录**逐字节相同**。
  assert.deepEqual(syntheticOf(forward), syntheticOf(reversed))
  // `/ops/monitor` 会先把 `/ops` 建出来：只建叶子节点的话树是断的。
  assert.deepEqual(syntheticOf(forward), [
    { id: 'runtime-directory:/ops', parentId: 0, name: 'ops', path: '/ops' },
    { id: 'runtime-directory:/ops/monitor', parentId: 'runtime-directory:/ops', name: 'monitor', path: '/ops/monitor' }
  ])
  assert.equal(forward.warnings.length, 2)
  for (const warning of forward.warnings) assert.match(warning, /占位目录/)
})

test('路径与已有菜单撞名时改写成 resource-<code>，并告警', () => {
  const { menus, warnings } = runtimeResourceMenusOf(baseMenus(), [
    // `file` 已经是 `/infra` 下的静态页面
    resource('iot_data', { name: '数据', path: 'file', parentPath: '/infra' })
  ])
  const created = menus.at(-1)
  assert.equal(created.path, 'resource-iot_data')
  assert.match(warnings.join('\n'), /撞名/)
})

test('visible=false 的资源不进菜单；其它资源正常进入', () => {
  const { menus } = runtimeResourceMenusOf(baseMenus(), [
    resource('hidden', { name: '隐藏', path: 'hidden', parentPath: '/infra', visible: false }),
    resource('shown', { name: '显示', path: 'shown', parentPath: '/infra' })
  ])
  const codes = menus
    .map((row) => row.runtimeResource)
    .filter((code) => code !== undefined)
  assert.deepEqual(codes, ['shown'])
})

test('没有任何资源时原样返回（不复制、不重排）', () => {
  const menus = baseMenus()
  const result = runtimeResourceMenusOf(menus, [])
  assert.deepEqual(result.menus, menus)
  assert.deepEqual(result.warnings, [])
})

test('摊平菜单树时回填 parentId，同 id 只认第一次出现', () => {
  const rows = flattenMenuRows([
    {
      id: 1,
      path: '/a',
      name: 'A',
      type: 1,
      children: [{ id: 2, path: 'b', name: 'B', type: 1, children: [{ id: 1, path: 'dupe', name: '重复' }] }]
    }
  ])
  assert.deepEqual(
    rows.map(({ row, parentId }) => [String(row.id), String(parentId)]),
    [
      ['1', '0'],
      ['2', '1']
    ]
  )
})
