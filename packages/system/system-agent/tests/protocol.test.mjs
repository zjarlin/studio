import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_THINKING_OPTIONS,
  buildClientContextJson,
  estimateTextTokens,
  formatTokenCount,
  mergeKnowledgeContext,
  normalizeChatOptions,
  normalizeConversationPage,
  normalizeKnowledgeContext,
  normalizeModelOptions,
  normalizeWriteOperationReviewPayload,
  parseStreamPayload,
} from '../frontend/components/ai-agent-chat/protocol.mjs'

test('parseStreamPayload ignores malformed and empty frames', () => {
  assert.equal(parseStreamPayload(''), null)
  assert.equal(parseStreamPayload('not-json'), null)
  assert.deepEqual(parseStreamPayload('{"type":"message"}'), { type: 'message' })
})

test('normalizeModelOptions unwraps common envelopes and dedupes names', () => {
  const models = normalizeModelOptions({
    data: {
      list: [
        { model: 'gpt-4.1', contextWindowTokens: 128000 },
        { name: 'gpt-4.1', defaultModel: true },
        { value: 'cheap-model' },
      ],
    },
  })
  assert.deepEqual(models, [
    { name: 'gpt-4.1', contextWindowTokens: 128000, defaultModel: true },
    { name: 'cheap-model' },
  ])
})

test('normalizeChatOptions falls back to built-in thinking levels', () => {
  assert.deepEqual(normalizeChatOptions({ data: {} }).thinkingIntensities, DEFAULT_THINKING_OPTIONS)
  assert.deepEqual(
    normalizeChatOptions({ thinkingIntensities: [{ label: '极低', value: 'minimal' }] }).thinkingIntensities,
    [{ label: '极低', value: 'minimal' }],
  )
})

test('normalizeConversationPage accepts list and records envelopes', () => {
  assert.deepEqual(
    normalizeConversationPage({ data: { list: [{ conversationId: 'c1', title: 'A', updateTime: 10 }], total: 3 } }),
    { list: [{ conversationId: 'c1', title: 'A', createTime: 10, updateTime: 10 }], total: 3 },
  )
})

test('knowledge context is normalized and merged by stable keys', () => {
  const first = normalizeKnowledgeContext({
    segments: [{ id: 1, documentId: 9, documentName: '手册', content: '第一条' }],
    graphRelations: [{ subject: 'A', predicate: '包含', objectValue: 'B' }],
    summary: '旧摘要',
  })
  const second = normalizeKnowledgeContext({
    segments: [
      { id: 1, documentId: 9, documentName: '手册', content: '第一条（更新）' },
      { id: 2, documentId: 9, documentName: '手册', content: '第二条' },
    ],
    graphRelations: [],
    summary: '新摘要',
  })
  const merged = mergeKnowledgeContext(first, second)
  assert.equal(merged.segments.length, 2)
  assert.equal(merged.segments[0].content, '第一条（更新）')
  assert.equal(merged.graphRelations.length, 1)
  assert.equal(merged.summary, '新摘要')
})

test('write operation payload keeps editable table metadata', () => {
  const review = normalizeWriteOperationReviewPayload({
    reviewId: 'r1',
    operationType: 'system.example.update',
    tables: [
      {
        key: 'rows',
        columns: [{ key: 'name', label: '名称', editable: true }],
        rows: [{ name: 'A' }],
        allowAddRows: true,
      },
    ],
  })
  assert.equal(review.reviewId, 'r1')
  assert.equal(review.confirmationRequired, true)
  assert.equal(review.tables[0].minRows, 1)
  assert.equal(review.tables[0].allowAddRows, true)
})

test('token and context helpers stay deterministic', () => {
  assert.equal(estimateTextTokens('12345678'), 2)
  assert.equal(formatTokenCount(128000), '128K')
  assert.equal(formatTokenCount(1500000), '1.5M')
  assert.equal(
    buildClientContextJson({ pageContext: { page: 'home' }, scene: 'global.ai', placement: 'center_modal' }),
    '{"page":"home","scene":"global.ai","placement":"center_modal"}',
  )
  assert.equal(buildClientContextJson({}), undefined)
  const knowledgeContext = JSON.parse(buildClientContextJson({ scene: 'global.ai', knowledgeMode: true }))
  assert.deepEqual(knowledgeContext.contextModes, ['knowledge'])
  assert.deepEqual(knowledgeContext.payloadTypes, ['knowledge', 'knowledge_context'])
  assert.equal(knowledgeContext.knowledgeRetrieval.vectorSearch, true)
})
