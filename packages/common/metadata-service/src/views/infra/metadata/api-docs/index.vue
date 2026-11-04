<template>
  <ContentWrap :body-style="{ padding: '0px' }" class="!mb-0">
    <div class="api-docs-toolbar">
      <el-input
        v-model="filter"
        class="!w-280px"
        clearable
        placeholder="按路径或方法过滤"
        size="small"
      />
      <div class="api-docs-actions">
        <span class="api-docs-count">{{ visibleOperations.length }} 个接口</span>
        <el-button size="small" @click="loadDocument">
          <Icon class="mr-5px" icon="ep:refresh" />刷新
        </el-button>
        <el-button :disabled="!document" size="small" @click="openRaw">
          <Icon class="mr-5px" icon="ep:document" />查看原始 JSON
        </el-button>
      </div>
    </div>

    <div v-loading="loading" class="api-docs-body">
      <el-empty v-if="!loading && error" :description="error" />
      <el-empty v-else-if="!loading && !visibleOperations.length" description="没有匹配的接口" />
      <el-collapse v-else v-model="activeTags">
        <el-collapse-item
          v-for="group in groupedOperations"
          :key="group.tag"
          :name="group.tag"
          :title="`${group.tag}（${group.operations.length}）`"
        >
          <div
            v-for="operation in group.operations"
            :key="`${operation.method}-${operation.path}`"
            class="api-docs-operation"
          >
            <div class="api-docs-operation-head">
              <span :class="['api-docs-method', `is-${operation.method.toLowerCase()}`]">
                {{ operation.method }}
              </span>
              <code class="api-docs-path">{{ operation.path }}</code>
              <span class="api-docs-summary">{{ operation.summary }}</span>
            </div>
            <div v-if="operation.description" class="api-docs-description">
              {{ operation.description }}
            </div>
            <el-tag v-if="operation.permission" class="mt-5px" size="small" type="info">
              {{ operation.permission }}
            </el-tag>
          </div>
        </el-collapse-item>
      </el-collapse>
    </div>
  </ContentWrap>
</template>
<script lang="ts" setup>
import { computed, onMounted, ref } from 'vue'
import { STUDIO_OPENAPI_PATH } from '../../../../api/studioMetadata'

defineOptions({ name: 'InfraMetadataApiDocs' })

const message = useMessage()

interface OpenApiOperation {
  summary: string
  description: string
  'x-permission'?: string
}

interface OpenApiDocument {
  paths?: Record<string, Record<string, OpenApiOperation & { tags?: string[] }>>
}

interface OperationRow extends Omit<OpenApiOperation, 'x-permission'> {
  permission: string
  method: string
  path: string
  tags: string[]
}

const loading = ref(false)
const error = ref('')
const filter = ref('')
const document = ref<OpenApiDocument>()
const activeTags = ref<string[]>([])

const operations = computed<OperationRow[]>(() => {
  const paths = document.value?.paths ?? {}
  const rows: OperationRow[] = []
  for (const [path, methods] of Object.entries(paths)) {
    for (const [method, operation] of Object.entries(methods)) {
      if (!['get', 'post', 'put', 'patch', 'delete'].includes(method.toLowerCase())) {
        continue
      }
      rows.push({
        method: method.toUpperCase(),
        path,
        summary: operation.summary || '',
        description: operation.description || '',
        permission: operation['x-permission'] || '',
        tags: operation.tags?.length ? operation.tags : ['未分组']
      })
    }
  }
  return rows.sort(
    (left, right) => left.path.localeCompare(right.path) || left.method.localeCompare(right.method)
  )
})

const visibleOperations = computed(() => {
  const keyword = filter.value.trim().toLowerCase()
  if (!keyword) {
    return operations.value
  }
  return operations.value.filter((row) =>
    `${row.method} ${row.path} ${row.summary} ${row.description}`.toLowerCase().includes(keyword)
  )
})

/** 按 OpenAPI tag 分组，便于按业务模块浏览接口。 */
const groupedOperations = computed(() => {
  const groups = new Map<string, OperationRow[]>()
  for (const row of visibleOperations.value) {
    const tag = row.tags[0] ?? '未分组'
    const rows = groups.get(tag) ?? []
    rows.push(row)
    groups.set(tag, rows)
  }
  return [...groups.entries()]
    .map(([tag, rows]) => ({ tag, operations: rows }))
    .sort((left, right) => left.tag.localeCompare(right.tag))
})

const documentUrl = () => STUDIO_OPENAPI_PATH

const loadDocument = async () => {
  loading.value = true
  error.value = ''
  try {
    const response = await fetch(documentUrl())
    if (!response.ok) {
      throw new Error(`接口文档读取失败：HTTP ${response.status}`)
    }
    document.value = (await response.json()) as OpenApiDocument
    activeTags.value = groupedOperations.value.map((group) => group.tag)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '接口文档读取失败'
  } finally {
    loading.value = false
  }
}

const openRaw = async () => {
  try {
    window.open(documentUrl(), '_blank', 'noopener')
  } catch (cause) {
    message.error(cause instanceof Error ? cause.message : '接口文档读取失败')
  }
}

onMounted(loadDocument)
</script>

<style scoped>
.api-docs-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.api-docs-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.api-docs-count {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.api-docs-body {
  min-height: 320px;
  padding: 8px 16px 16px;
}

.api-docs-operation {
  padding: 10px 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.api-docs-operation:last-child {
  border-bottom: none;
}

.api-docs-operation-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.api-docs-method {
  min-width: 56px;
  padding: 2px 6px;
  font-size: 11px;
  font-weight: 600;
  text-align: center;
  color: #fff;
  border-radius: 3px;
  background-color: var(--el-color-info);
}

.api-docs-method.is-get {
  background-color: var(--el-color-primary);
}

.api-docs-method.is-post {
  background-color: var(--el-color-success);
}

.api-docs-method.is-put,
.api-docs-method.is-patch {
  background-color: var(--el-color-warning);
}

.api-docs-method.is-delete {
  background-color: var(--el-color-danger);
}

.api-docs-path {
  font-family: var(--el-font-family-monospace, monospace);
  font-size: 12px;
  word-break: break-all;
}

.api-docs-summary {
  font-size: 12px;
  color: var(--el-text-color-regular);
}

.api-docs-description {
  margin-top: 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
