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
// | `base` | 节点手写的静态过滤到不了表格子控件，运行时按**登记里**那条走 |
// | `requiredOnly` | 表单子控件不折叠，角色页会回到「九个字段平铺」的旧样子 |
//
// 这四条都是**静默**失效，所以必须有判据钉住。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { layoutChildNodes, layoutParts } from '../frontend/project-assets/layoutWidgets.ts'

const layoutNode = (config) => ({ id: 'page_0', symbol: 'page-crud-layout', config })

test('布局把自己那五项配置传给每一个子控件', () => {
    const writePath = { create: '/system/dept/create', update: '/system/dept/update' }
    const config = {
        source: 'system_dept',
        rowKey: 'id',
        treeParentKey: 'parentId',
        writePath,
        base: { deleted: 1 },
        requiredOnly: true
    }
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
        // `base` 是「这一页只看哪些行」。它漏传时症状最像「配了没生效」：
        // 面板上写着回收站视图，运行起来仍是登记里那条 `deleted: 0`。
        assert.deepEqual(view.config.base, { deleted: 1 }, `${part} 丢了 base`)
        // 表单节点上的折叠开关也要跟着布局走：否则面板里「必填优先」看着开了，
        // 运行态仍是九个字段平铺。
        assert.equal(view.config.requiredOnly, true, `${part} 丢了 requiredOnly`)
    }
})

test('没配置的五项不凭空出现（子控件该吃来源登记里的默认值）', () => {
    for (const { view } of layoutChildNodes(layoutNode({ source: 'system_post' }))) {
        assert.equal('rowKey' in view.config, false)
        assert.equal('treeParentKey' in view.config, false)
        assert.equal('writePath' in view.config, false)
        // 未配置时不能补 `false`：表单默认就是「平铺全部字段」，多一个假值只会
        // 让「配没配」和「值是什么」两件事混在一起。
        assert.equal('requiredOnly' in view.config, false)
        // 节点没写 `base` 时不能补一个 `{}`：空对象在 `withMetaConfig()` 里
        // 会被当成「节点显式配了」，于是登记里那条 `deleted: 0` 也一起被按掉。
        assert.equal('base' in view.config, false)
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

/* ---------- 布局与宿主的两个方向：数据下行、请求上行 ---------- */

// 两处协议此前**两边不一致**，而且都不会报错：
//
// | 方向 | `page-split-layout`（正确） | `page-crud-layout`（错） | 症状 |
// | --- | --- | --- | --- |
// | 宿主 → 布局 | 读 `data.children[part]` | 读 `data[nodeId + '::table']` | 表格永远 0 行、列全空 |
// | 布局 → 宿主 | 请求带 `part` + `child` | 请求只带 `part` | 点查询/翻页没反应 |
//
// 两条都不抛异常，所以只有浏览器里「看表格有没有数据」能发现。这里把协议钉成判据。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { layoutChildRequest } from '../frontend/project-assets/layoutWidgets.ts'

const widgetDir = fileURLToPath(
    new URL('../../scada-widgets/frontend/plugins/page-widgets/', import.meta.url)
)
const crudLayoutSource = readFileSync(widgetDir + 'PageCrudLayout.vue', 'utf8')
const splitLayoutSource = readFileSync(widgetDir + 'PageSplitLayout.vue', 'utf8')

test('两种布局都从 data.children 取子控件数据（同一份宿主契约）', () => {
    for (const [name, source] of [
        ['page-crud-layout', crudLayoutSource],
        ['page-split-layout', splitLayoutSource]
    ]) {
        assert.match(
            source,
            /data\?\.children/,
            `${name} 没有从 data.children 取数据 —— 表格会永远空白`
        )
        assert.doesNotMatch(
            source,
            /data\.value\[nodeId/,
            `${name} 还在读 data[nodeId + '::part']（宿主早已改成 children）`
        )
    }
})

test('两种布局的请求都带 child，宿主才能改写回子控件 ID', () => {
    for (const [name, source] of [
        ['page-crud-layout', crudLayoutSource],
        ['page-split-layout', splitLayoutSource]
    ]) {
        // 两种写法的等价形态：`child: nodeId + '::' + part` 与把它先算成变量再
        // `{ part, child }` 一起上抛。判据只关心「这次 emit 的 params 里有没有 child」。
        assert.match(
            source,
            /part[,\s][\s\S]{0,120}?child/,
            `${name} 的请求没带 child —— layoutChildRequest() 会判成「不是布局请求」并丢弃`
        )
    }
})

test('带 part + child 的请求被改写成交给子控件的请求', () => {
    const rewritten = layoutChildRequest({
        nodeId: 'page_0',
        kind: 'query',
        params: { source: 'system_post', part: 'table', child: 'page_0::table', pageNo: 1 }
    })
    assert.equal(rewritten.nodeId, 'page_0::table')
    assert.equal(rewritten.kind, 'query')
    assert.equal(rewritten.params.source, 'system_post')
    // 协议字段不进下游参数：子控件与接口都不认识 `part` / `child`。
    assert.equal('part' in rewritten.params, false)
    assert.equal('child' in rewritten.params, false)
})

test('只有 part 没有 child 的请求不算布局请求（这正是旧 bug 的丢弃路径）', () => {
    const notLayout = layoutChildRequest({
        nodeId: 'page_0',
        kind: 'refresh',
        params: { source: 'system_post', part: 'table' }
    })
    assert.equal(notLayout, undefined)
})
