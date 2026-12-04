import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveCrudLayoutRegions } from '../frontend/plugins/page-widgets/page-widgets.mjs'

test('CRUD 布局只接管匹配且存在的图元，其他图元留在画布', () => {
  const { layouts, used } = resolveCrudLayoutRegions([
    { id: 'main', symbol: 'page-crud-layout', config: { searchNode: 'query', toolbarNode: 'button', contentNode: 'table' } },
    { id: 'second', symbol: 'page-crud-layout', config: { searchNode: 'query', toolbarNode: 'missing', contentNode: 'form' } },
    { id: 'standalone', symbol: 'page-crud-layout' },
    { id: 'query', symbol: 'page-query-bar' },
    { id: 'button', symbol: 'page-action-button' },
    { id: 'table', symbol: 'page-asset-table' },
    { id: 'form', symbol: 'page-asset-form' }
  ])

  assert.deepEqual([...layouts], [
    ['main', { search: 'query', toolbar: 'button', content: 'table' }],
    ['second', {}]
  ])
  assert.deepEqual([...used].sort(), ['button', 'query', 'table'])
})
