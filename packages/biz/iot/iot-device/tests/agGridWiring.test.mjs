// 物模型表格的 AG Grid 接线约束。
//
// 这两条都是「静态看全绿、运行时静默失效」的类型，纯逻辑单测覆盖不到，所以在这里把
// 源码里的判据钉住（浏览器验收见 README 的 AG Grid 33+ 说明）：
//
//   1. AG Grid 33 起社区功能拆成模块，不注册就不生效且不报错 —— 症状是表格能渲染、
//      但双击进不了编辑（「无法输入」）、行选择与 refreshCells 静默失灵；
//   2. ag-grid-vue3 33 起会把 `:row-data` 传入的普通对象行**深拷贝**一份，网格编辑的
//      是副本，`rows` 与物模型文档拿不到改动 —— 症状是「能输入、保存后丢失」。
//      所以行数据必须走 `api.setGridOption('rowData', ...)`，不能走属性绑定。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'

const dir = resolve('frontend/views/iot/assembly/thing-model')
const grid = readFileSync(`${dir}/ThingModelGrid.vue`, 'utf8')
const setup = readFileSync(`${dir}/agGridSetup.ts`, 'utf8')

test('AG Grid 社区模块在使用前注册', () => {
  assert.match(setup, /ModuleRegistry\.registerModules\(/, 'agGridSetup.ts 必须注册模块')
  assert.match(setup, /AllCommunityModule/, '注册的模块至少要包含 AllCommunityModule')
  assert.match(grid, /import '\.\/agGridSetup(\.ts)?'/, 'ThingModelGrid 必须副作用引入 agGridSetup')
})

test('行数据通过 API 交给网格，不绑定会被深拷贝的 :row-data', () => {
  assert.doesNotMatch(
    grid,
    /:row-data\s*=/,
    '不要绑定 :row-data：ag-grid-vue3 33+ 会深拷贝普通对象行，编辑只改副本',
  )
  assert.match(
    grid,
    /setGridOption\(\s*'rowData'/,
    '初始与替换都必须用 api.setGridOption(\'rowData\', ...) 交出源数组',
  )
})

test('同时引入旧 CSS 时必须关掉默认 Theming API', () => {
  assert.match(grid, /ag-theme-quartz\.css/, '本组件用的是 legacy CSS 主题')
  assert.match(grid, /theme="legacy"/, '引入 ag-theme-*.css 时必须显式 theme="legacy"')
})
