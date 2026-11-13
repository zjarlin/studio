<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { DrawingCommand, DrawingScene } from '../scene.mjs'
import { blockType, dataPorts } from './model.mjs'
import { fbdMessages } from './messages'
import type { DataflowResult } from './engine.mjs'

const props = defineProps<{
  scene: DrawingScene
  result: DataflowResult
  apply: (commands: DrawingCommand[]) => boolean
}>()
const { t } = useI18n({ useScope: 'local', messages: fbdMessages })
const from = ref('')
const to = ref('')
const port = ref('')
const objects = computed(() => [...props.scene.nodes, ...(props.scene.shapes ?? [])])
const sources = computed(() => props.scene.nodes.filter((node) => blockType(node)))
const targets = computed(() =>
  objects.value.filter(
    (node) => node.id !== from.value && dataPorts(node).some((item) => item.direction === 'input')
  )
)
const ports = computed(() => {
  const node = objects.value.find((entry) => entry.id === to.value)
  return node ? dataPorts(node).filter((entry) => entry.direction === 'input') : []
})
const lines = computed(() => props.scene.connections.filter((line) => line.kind === 'data'))
watch(to, () => {
  port.value = ports.value[0]?.id ?? ''
})
function label(id: string) {
  const node = objects.value.find((entry) => entry.id === id)
  return (node && ('label' in node ? node.label : node.text)) || id
}
function portLabel(value: string) {
  return value.startsWith('data:') ? t(value.slice(5)) : value
}
function connect() {
  if (!from.value || !to.value || !port.value) {
    return
  }
  const id =
    'data-' +
    Array.from(crypto.getRandomValues(new Uint8Array(8)), (value) =>
      value.toString(16).padStart(2, '0')
    ).join('')
  props.apply([
    {
      op: 'connect',
      kind: 'data',
      id,
      from: { node: from.value, port: 'out' },
      to: { node: to.value, port: port.value }
    }
  ])
}
</script>

<template>
  <section class="data-connections" data-testid="data-connections">
    <p>{{ t('hint') }}</p>
    <label
      >{{ t('from')
      }}<select v-model="from" data-testid="fbd-from">
        <option value="">{{ t('empty') }}</option>
        <option v-for="node in sources" :key="node.id" :value="node.id">
          {{ label(node.id) }}
        </option>
      </select></label
    >
    <label
      >{{ t('to')
      }}<select v-model="to" data-testid="fbd-to">
        <option value="">{{ t('empty') }}</option>
        <option v-for="node in targets" :key="node.id" :value="node.id">
          {{ label(node.id) }}
        </option>
      </select></label
    >
    <label
      >{{ t('port')
      }}<select v-model="port" data-testid="fbd-port">
        <option v-for="entry in ports" :key="entry.id" :value="entry.id">
          {{ portLabel(entry.id) }} · {{ entry.dataType }}
        </option>
      </select></label
    >
    <button
      type="button"
      data-testid="fbd-connect"
      :disabled="!from || !to || !port"
      @click="connect"
    >
      {{ t('connect') }}
    </button>
    <ul>
      <li v-for="line in lines" :key="line.id">
        <span
          >{{ label(line.from.node) }} → {{ label(line.to.node) }} ·
          {{ portLabel(line.to.port) }}</span
        >
        <output>{{
          result.blocks[line.from.node]?.status === 'good'
            ? JSON.stringify(result.blocks[line.from.node]?.value)
            : result.blocks[line.from.node]?.quality ?? '—'
        }}</output>
        <button
          type="button"
          :aria-label="t('remove')"
          @click="apply([{ op: 'remove', id: line.id }])"
        >
          ×
        </button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.data-connections {
  display: grid;
  gap: 10px;
}
p {
  margin: 0;
  font-size: 12px;
  color: var(--scada-text-muted);
}
label {
  display: grid;
  gap: 4px;
}
select {
  width: 100%;
  min-height: 30px;
  color: var(--scada-text);
  background: var(--scada-bg-panel);
  border: 1px solid var(--scada-border-strong);
}
ul {
  padding: 0;
  margin: 0;
  list-style: none;
}
li {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  font-size: 12px;
}
li span {
  flex: 1;
  overflow-wrap: anywhere;
}
output {
  color: var(--scada-text);
}
</style>
