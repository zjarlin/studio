import assert from 'node:assert/strict'
import test from 'node:test'
import { validateSymbolDefinition } from '../../../../../common/canvas-kernel/src/catalog/catalog.mjs'
import {
  addPathPart,
  addPort,
  addTextPart,
  draftFromSymbol,
  emptySymbolDraft,
  removePart,
  removePort,
  symbolContentFromDraft,
  updatePart
} from './symbol-draft.mjs'

// 在线图元的边界：草稿必须能通过共享严格校验，否则"画得出来、存不进库"。

test('空白图元与在线编辑结果都能通过共享符号校验', () => {
  let draft = emptySymbolDraft()
  const validated = validateSymbolDefinition({
    code: draft.code,
    name: draft.name,
    ...symbolContentFromDraft(draft)
  })
  assert.equal(validated.parts.length, 1)
  assert.equal(validated.code, 'custom_symbol')

  draft = addPathPart(draft)
  draft = addTextPart(draft, '泵')
  draft = updatePart(draft, draft.parts[1].id, { fill: 'accent', strokeWidth: 4 })
  draft = addPort(draft, 64, 8)
  const saved = validateSymbolDefinition({
    code: draft.code,
    name: draft.name,
    ...symbolContentFromDraft(draft)
  })
  assert.equal(saved.parts.length, 3)
  assert.equal(saved.ports.length, 1)
  assert.equal(saved.parts.find((part) => part.id === draft.parts[1].id).fill, 'accent')
})

test('在线编辑不接受非 custom_ 标识与空分类', () => {
  const draft = emptySymbolDraft()
  assert.throws(() => symbolContentFromDraft({ ...draft, code: 'pump' }), /custom_/)
  assert.throws(() => symbolContentFromDraft({ ...draft, code: 'bad code' }), /custom_/)
  // JVM 端表头只接受字母、数字与下划线，连字符必须在前端就拦下。
  assert.throws(() => symbolContentFromDraft({ ...draft, code: 'custom_pump-v2' }), /custom_/)
  assert.throws(() => symbolContentFromDraft({ ...draft, category: '  ' }), /分类不能为空/)
})

test('部件增删保持唯一 ID 且至少保留一个', () => {
  let draft = emptySymbolDraft()
  draft = addPathPart(draft)
  draft = addPathPart(draft)
  assert.equal(new Set(draft.parts.map((part) => part.id)).size, draft.parts.length)
  const first = draft.parts[0].id
  draft = removePart(draft, first)
  assert.equal(draft.parts.length, 2)
  assert.throws(() => removePart({ ...draft, parts: [draft.parts[0]] }, draft.parts[0].id), /至少需要一个部件/)
  assert.throws(() => removePart(draft, 'nope'), /部件不存在/)
})

test('更新部件只接受白名单字段，颜色取值受限', () => {
  let draft = emptySymbolDraft()
  const id = draft.parts[0].id
  draft = updatePart(draft, id, { fill: 'warm', strokeWidth: 3, renderer: 'evil()' })
  assert.equal(draft.parts[0].fill, 'warm')
  assert.equal(draft.parts[0].strokeWidth, 3)
  assert.equal(draft.parts[0].renderer, undefined)
  assert.throws(() => updatePart(draft, id, { fill: 'javascript:alert(1)' }), /颜色不合法/)
  assert.throws(() => updatePart(draft, 'nope', { fill: 'body' }), /部件不存在/)
})

test('端口必须落在图元范围内，且可删除', () => {
  let draft = emptySymbolDraft()
  draft = addPort(draft, 0, 0)
  draft = addPort(draft, draft.width, draft.height)
  assert.equal(draft.ports.length, 2)
  assert.throws(() => addPort(draft, -1, 0), /范围内/)
  assert.throws(() => addPort(draft, draft.width + 1, 0), /范围内/)
  const removed = removePort(draft, draft.ports[0].id)
  assert.equal(removed.ports.length, 1)
  assert.throws(() => removePort(draft, 'nope'), /端口不存在/)
})

test('已有图元可回编，未知字段不写回', () => {
  const asset = {
    id: '1',
    code: 'custom_pump',
    kind: 'SYMBOL',
    name: '泵',
    content: {
      category: '泵',
      width: 128,
      height: 128,
      parts: [{ id: 'icon', d: 'M 0 0 H 20 V 20 Z', fill: 'body', stroke: 'outline', strokeWidth: 2 }],
      ports: [],
      signals: [],
      // 运行态注入或旧渲染参数不得随回编写回资产。
      runtime: { evil: true }
    }
  }
  const draft = draftFromSymbol(asset)
  assert.equal(draft.code, 'custom_pump')
  assert.equal(draft.category, '泵')
  assert.equal(draft.runtime, undefined)
  assert.equal(symbolContentFromDraft(draft).runtime, undefined)
  assert.throws(() => draftFromSymbol({ id: '2', code: 'x', kind: 'SCREEN', content: {} }), /不是项目图元/)
})
