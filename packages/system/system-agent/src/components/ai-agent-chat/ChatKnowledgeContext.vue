<template>
  <details v-if="hasContext" class="ai-agent-knowledge">
    <summary class="ai-agent-knowledge__header">
      <span>知识库检索</span>
      <span class="ai-agent-knowledge__meta">{{ summaryText }}</span>
    </summary>
    <p v-if="safeContext.summary" class="ai-agent-knowledge__summary">{{ safeContext.summary }}</p>
    <section v-if="documents.length" class="ai-agent-knowledge__section">
      <h4>引用片段</h4>
      <article v-for="document in documents" :key="document.id" class="ai-agent-knowledge__document">
        <header>
          <strong>{{ document.title }}</strong>
          <span>{{ document.segments.length }} 段</span>
        </header>
        <p v-for="segment in document.segments" :key="segment.id" class="ai-agent-knowledge__segment">
          {{ segment.content }}
        </p>
      </article>
    </section>
    <section v-if="safeContext.graphRelations.length" class="ai-agent-knowledge__section">
      <h4>关联关系</h4>
      <ul class="ai-agent-knowledge__relations">
        <li v-for="relation in safeContext.graphRelations" :key="relationKey(relation)">
          <strong>{{ relation.subject }}</strong>
          <span>{{ relation.predicate }}</span>
          <strong>{{ relation.objectValue }}</strong>
          <small v-if="relation.context">{{ relation.context }}</small>
        </li>
      </ul>
    </section>
  </details>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { KnowledgeContext, KnowledgeRelation, KnowledgeSegment } from './types'

const props = defineProps<{ context?: KnowledgeContext }>()

const safeContext = computed<KnowledgeContext>(() => props.context || { segments: [], graphRelations: [] })

const hasContext = computed(() => {
  const context = safeContext.value
  return Boolean(context.summary || context.segments.length || context.graphRelations.length)
})

const summaryText = computed(() => {
  const context = props.context
  if (!context) return ''
  return [
    context.segments.length ? `${context.segments.length} 个片段` : '',
    context.graphRelations.length ? `${context.graphRelations.length} 条关系` : '',
  ]
    .filter(Boolean)
    .join(' · ')
})

const documents = computed(() => {
  const groups = new Map<number, { id: number; title: string; segments: KnowledgeSegment[] }>()
  for (const segment of props.context?.segments || []) {
    const document = groups.get(segment.documentId)
    if (document) {
      document.segments.push(segment)
      continue
    }
    groups.set(segment.documentId, {
      id: segment.documentId,
      title: segment.documentName,
      segments: [segment],
    })
  }
  return Array.from(groups.values())
})

const relationKey = (relation: KnowledgeRelation): string =>
  relation.id || `${relation.subject}:${relation.predicate}:${relation.objectValue}`
</script>

<style scoped>
.ai-agent-knowledge {
  margin-top: 10px;
  border: 1px solid var(--ai-agent-border);
  border-radius: 8px;
  background: var(--ai-agent-surface);
  padding: 8px 10px;
  font-size: 12px;
  color: var(--ai-agent-muted);
}
.ai-agent-knowledge__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  cursor: pointer;
  font-weight: 600;
  color: var(--ai-agent-text);
}
.ai-agent-knowledge__meta {
  font-weight: 400;
  color: var(--ai-agent-muted);
}
.ai-agent-knowledge__summary {
  margin: 8px 0 0;
  line-height: 1.7;
}
.ai-agent-knowledge__section {
  margin-top: 10px;
}
.ai-agent-knowledge__section h4 {
  margin: 0 0 6px;
  font-size: 12px;
  color: var(--ai-agent-text);
}
.ai-agent-knowledge__document {
  border-top: 1px solid var(--ai-agent-border);
  padding-top: 8px;
  margin-top: 8px;
}
.ai-agent-knowledge__document:first-of-type {
  border-top: 0;
  padding-top: 0;
  margin-top: 0;
}
.ai-agent-knowledge__document header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.ai-agent-knowledge__document header span {
  font-size: 11px;
}
.ai-agent-knowledge__segment {
  margin: 6px 0 0;
  line-height: 1.7;
  white-space: pre-wrap;
}
.ai-agent-knowledge__relations {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 6px;
}
.ai-agent-knowledge__relations li {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: baseline;
}
.ai-agent-knowledge__relations small {
  width: 100%;
  color: var(--ai-agent-muted);
}
</style>
