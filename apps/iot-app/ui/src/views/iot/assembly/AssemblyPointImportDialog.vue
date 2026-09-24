<template>
  <el-dialog v-model="visible" title="批量导入点位" width="820px" append-to-body>
    <el-alert
      type="info"
      :closable="false"
      show-icon
      title="支持粘贴 JSON 数组或 CSV。属性键需与物模型一致；未列出的属性保持原绑定。"
    />
    <div class="import-toolbar">
      <el-radio-group v-model="mode">
        <el-radio-button value="json">JSON</el-radio-button>
        <el-radio-button value="csv">CSV</el-radio-button>
      </el-radio-group>
      <el-select v-model="targetConnectionId" placeholder="默认连接" class="import-toolbar__connection">
        <el-option v-for="connection in connections" :key="connection.id" :label="connection.name" :value="connection.id!" />
      </el-select>
      <el-button @click="fillSample">填充示例</el-button>
    </div>
    <el-input v-model="payload" :rows="12" type="textarea" placeholder="粘贴点位表内容" />
    <template #footer>
      <span class="import-footer">
        <span v-if="result" :class="['import-result', result.errors.length ? 'is-error' : 'is-ok']">
          已解析 {{ result.accepted.length }} 条{{ result.errors.length ? `，${result.errors.length} 条已跳过` : '' }}
        </span>
        <el-button @click="visible = false">取消</el-button>
        <el-button type="primary" @click="preview">解析预览</el-button>
        <el-button :disabled="!result?.accepted.length" type="success" @click="apply">应用到表单</el-button>
      </span>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import type { ConnectionConfiguration, PropertyConfiguration } from './types'

interface ParsedPoint {
  key: string
  connectionId: string
  readAddress?: string
  writeAddress?: string
  scale: number
  offset: number
  quadratic: number
}

interface ParseResult {
  accepted: ParsedPoint[]
  errors: string[]
}

const props = defineProps<{
  connections: ConnectionConfiguration[]
  propertyKeys: string[]
  existing: PropertyConfiguration[]
}>()
const emit = defineEmits<{ apply: [points: ParsedPoint[]] }>()

const visible = ref(false)
const mode = ref<'json' | 'csv'>('json')
const payload = ref('')
const targetConnectionId = ref<string>()
const result = ref<ParseResult>()

function open() {
  visible.value = true
  result.value = undefined
  targetConnectionId.value ||= props.connections.find((c) => c.id)?.id
}

function fillSample() {
  if (mode.value === 'json') {
    payload.value = JSON.stringify(
      [
        { key: 'main.temperature', readAddress: 'DB1.DBD0', scale: 0.1, offset: 0, quadratic: 0 },
        { key: 'main.pressure', readAddress: 'DB1.DBD4', scale: 1, offset: 0, quadratic: 0 }
      ],
      null,
      2
    )
    return
  }
  payload.value = [
    'key,readAddress,writeAddress,scale,offset,quadratic',
    'main.temperature,DB1.DBD0,,0.1,0,0',
    'main.pressure,DB1.DBD4,,1,0,0'
  ].join('\n')
}

function preview() {
  result.value = mode.value === 'json' ? parseJson(payload.value) : parseCsv(payload.value)
}

function apply() {
  if (!result.value?.accepted.length) return
  emit('apply', result.value.accepted)
  visible.value = false
}

function parseJson(text: string): ParseResult {
  const errors: string[] = []
  let rows: unknown
  try {
    rows = JSON.parse(text)
  } catch {
    return { accepted: [], errors: ['JSON 解析失败，请检查格式'] }
  }
  if (!Array.isArray(rows)) return { accepted: [], errors: ['顶层必须是数组'] }
  return collect(rows as Record<string, unknown>[], errors)
}

function parseCsv(text: string): ParseResult {
  const errors: string[] = []
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  if (lines.length < 2) return { accepted: [], errors: ['CSV 至少需要表头和一行数据'] }
  const header = lines[0].split(',').map((cell) => cell.trim())
  const rows = lines.slice(1).map((line) => {
    const cells = line.split(',').map((cell) => cell.trim())
    return Object.fromEntries(header.map((name, index) => [name, cells[index] ?? '']))
  })
  return collect(rows, errors)
}

function collect(rows: Record<string, unknown>[], errors: string[]): ParseResult {
  const accepted: ParsedPoint[] = []
  const seen = new Set<string>()
  rows.forEach((row, index) => {
    const key = String(row.key ?? row.propertyKey ?? '').trim()
    if (!key) {
      errors.push(`第 ${index + 1} 行缺少 key`)
      return
    }
    if (props.propertyKeys.length && !props.propertyKeys.includes(key)) {
      errors.push(`第 ${index + 1} 行属性 ${key} 不在当前物模型中`)
      return
    }
    if (seen.has(key)) {
      errors.push(`第 ${index + 1} 行属性 ${key} 重复`)
      return
    }
    const connectionId = String(row.connectionId ?? row.connection ?? targetConnectionId.value ?? '').trim()
    if (!connectionId || !props.connections.some((c) => c.id === connectionId)) {
      errors.push(`第 ${index + 1} 行未指定有效连接`)
      return
    }
    seen.add(key)
    accepted.push({
      key,
      connectionId,
      readAddress: optional(row.readAddress ?? row.read),
      writeAddress: optional(row.writeAddress ?? row.write),
      scale: number(row.scale, 1),
      offset: number(row.offset, 0),
      quadratic: number(row.quadratic, 0)
    })
  })
  return { accepted, errors }
}

function optional(value: unknown): string | undefined {
  const text = String(value ?? '').trim()
  return text || undefined
}

function number(value: unknown, fallback: number): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

defineExpose({ open })
</script>

<style scoped lang="scss">
.import-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 12px 0;

  &__connection {
    width: 220px;
  }
}

.import-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
}

.import-result {
  margin-right: auto;
  font-size: 12px;

  &.is-error {
    color: var(--el-color-danger);
  }

  &.is-ok {
    color: var(--el-color-success);
  }
}
</style>
