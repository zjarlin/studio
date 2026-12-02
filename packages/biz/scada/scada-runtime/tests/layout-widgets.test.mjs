// 布局图元 → 子控件配置的传递。
//
// 布局（`page-crud-layout` / `page-split-layout`）把「查询栏 + 表格 + 表单」这些
// 子控件**不放进画面节点表**，而是在运行时按区域现造一份子节点配置。
// 于是属性面板只长在布局节点上，子控件那份配置由 `layoutChildNodes()` 拼出来 ——
// 漏一个键的症状是「面板里配了、运行时没生效」，而不是报错：
//
// | 键 | 漏了会怎样 |
// | --- | --- |
// | `rowKey` | 表格按 `id` 兜底认行，主键不是 `id` 的登记选中态错行 |
// | `treeParentKey` | 树表退化成平铺（`system_dept` 这种自引用表看不出层级） |
// | `writePath` | 写动作回落 `runtime-crud`，绕过业务端点的不变量 |
//
// 这三条都是**静默**失效，所以必须有判据钉住。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { layoutChildNodes, layoutParts } from '../frontend/project-assets/layoutWidgets.ts'

const layoutNode = (config) => ({ id: 'page_0', symbol: 'page-crud-layout', config })

test('布局把自己那三项配置传给每一个子控件', () => {
    const writePath = { create: '/system/dept/create', update: '/system/dept/update' }
    const config = { source: 'system_dept', rowKey: 'id', treeParentKey: 'parentId', writePath }
    const children = layoutChildNodes(layoutNode(config))
    assert.deepEqual(
        children.map((child) => child.part),
        ['query', 'table', 'form']
    )
    for (const { part, view } of children) {
        assert.equal(view.config.source, 'system_dept', `${part} 丢了来源`)
        assert.equal(view.config.rowKey, 'id', `${part} 丢了 rowKey`)
        assert.equal(view.config.treeParentKey, 'parentId', `${part} 丢了 treeParentKey`)
        assert.deepEqual(view.config.writePath, writePath, `${part} 丢了 writePath`)
    }
})

test('没配置的三项不凭空出现（子控件该吃来源登记里的默认值）', () => {
    for (const { view } of layoutChildNodes(layoutNode({ source: 'system_post' }))) {
        assert.equal('rowKey' in view.config, false)
        assert.equal('treeParentKey' in view.config, false)
        assert.equal('writePath' in view.config, false)
    }
})

test('子控件 ID 与区域稳定：同一布局两次生成结果逐键相同', () => {
    const config = { source: 'system_role', rowKey: 'id' }
    assert.deepEqual(layoutChildNodes(layoutNode(config)), layoutChildNodes(layoutNode(config)))
    for (const { child, part } of layoutChildNodes(layoutNode(config))) {
        assert.equal(child, `page_0::${part}`)
    }
})

test('左树右表的区域比纯 CRUD 多一棵树', () => {
    assert.deepEqual(layoutParts('page-crud-layout', {}), ['query', 'table', 'form'])
    assert.deepEqual(layoutParts('page-split-layout', {}), ['tree', 'query', 'table', 'form'])
    // 筛选栏是开关项：打开才多一行，既有画面不会因为本次改动多出一行输入框。
    assert.deepEqual(layoutParts('page-crud-layout', { showFilter: true }), ['filter', 'query', 'table', 'form'])
})

test('非布局图元不产出子控件', () => {
    assert.deepEqual(layoutChildNodes({ id: 'x', symbol: 'page-asset-table', config: {} }), [])
})
