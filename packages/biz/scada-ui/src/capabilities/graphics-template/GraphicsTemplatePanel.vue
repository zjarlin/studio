<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '../../host/i18n'
import {
  bumpTemplate,
  defineTemplate,
  instantiate,
  overrideInstance,
  resolveAll
} from './graphics-template.mjs'

const { t } = useI18n()

interface SlotRow {
  name: string
  label?: string
}

interface ElementRow {
  key: string
  shape: string
  text: string
  fill: string
}

interface InstanceRow {
  id: string
  name: string
  bindings: Record<string, string>
  overrides: Record<string, { fill?: string }>
}

// 图形模板：图元构成与逻辑相同、只有关联变量不同的对象，用模板复用（白皮书 §5.7.9）。
const templateId = ref('pump')
const templateName = ref('泵')
const templateVersion = ref(1)
const slots = ref<SlotRow[]>([
  { name: 'tag', label: '位号' },
  { name: 'state', label: '状态' }
])
const elements = ref<ElementRow[]>([
  { key: 'body', shape: 'circle', text: '${tag}', fill: '#0099ff' },
  { key: 'label', shape: 'text', text: '${tag} 状态 ${state}', fill: '#ffffff' }
])

// 以模板为范本创建的图形对象实例，各自绑定不同变量。
const instances = ref<InstanceRow[]>([
  { id: 'P101', name: 'P101', bindings: { tag: 'P101', state: '运行' }, overrides: {} },
  { id: 'P102', name: 'P102', bindings: { tag: 'P102', state: '停止' }, overrides: {} }
])

const slotNames = computed(() => slots.value.map((slot) => slot.name.trim()).filter(Boolean))

const template = computed(() =>
  defineTemplate({
    id: templateId.value.trim() || 'template',
    name: templateName.value.trim() || templateId.value,
    slots: slots.value.map((slot) => ({ name: slot.name.trim(), label: slot.label })),
    elements: elements.value.map((element) => ({
      key: element.key.trim(),
      shape: element.shape,
      text: element.text,
      fill: element.fill
    }))
  })
)

// 模板一改，所有实例即时重算；纯计算，错误随结果返回，不在 computed 里写状态。
const resolved = computed(() => {
  try {
    const list = instances.value.map((row) =>
      overrideInstance(
        instantiate(
          { ...template.value, version: templateVersion.value } as never,
          Object.fromEntries(slotNames.value.map((name) => [name, row.bindings[name] ?? ''])),
          { id: row.id, name: row.name }
        ),
        { elements: row.overrides }
      )
    )
    return { rows: resolveAll([{ ...template.value, version: templateVersion.value } as never], list), error: '' }
  } catch (cause) {
    return { rows: [], error: cause instanceof Error ? cause.message : String(cause) }
  }
})

const resolvedRows = computed(() => resolved.value.rows)
const error = computed(() => resolved.value.error)

// 修改模板结构后升版，界面据此把实例标记为已刷新。
function editTemplate() {
  templateVersion.value += 1
}

function addSlot() {
  slots.value.push({ name: `slot${slots.value.length + 1}`, label: '' })
}

function removeSlot(index: number) {
  slots.value.splice(index, 1)
}

function addElement() {
  elements.value.push({ key: `element${elements.value.length + 1}`, shape: 'rect', text: '${tag}', fill: '#0099ff' })
}

function removeElement(index: number) {
  elements.value.splice(index, 1)
}

function addInstance() {
  const id = `P${100 + instances.value.length + 1}`
  instances.value.push({
    id,
    name: id,
    bindings: Object.fromEntries(slotNames.value.map((name) => [name, id])),
    overrides: {}
  })
}

function removeInstance(index: number) {
  instances.value.splice(index, 1)
}

// 把模板当前图元结构写回（升版），模拟「修改模板」。
function applyTemplateChange() {
  editTemplate()
}
</script>

<template>
  <div class="graphics-template">
    <div class="panel">
      <div class="panel-head">
        <span>{{ t('scada.graphicsTemplate') }}</span>
        <el-button size="small" type="primary" @click="applyTemplateChange">{{ t('scada.graphicsEditTemplate') }}</el-button>
      </div>
      <div class="grid">
        <el-input v-model="templateId" :placeholder="t('scada.graphicsTemplateId')" />
        <el-input v-model="templateName" :placeholder="t('scada.graphicsTemplateName')" />
        <span class="version">{{ t('scada.graphicsVersion') }} {{ templateVersion }}</span>
      </div>

      <div class="subhead">{{ t('scada.graphicsSlots') }}<el-button size="small" @click="addSlot">{{ t('scada.graphicsAdd') }}</el-button></div>
      <el-table :data="slots" size="small">
        <el-table-column :label="t('scada.graphicsSlotName')">
          <template #default="{ row }"><el-input v-model="row.name" size="small" /></template>
        </el-table-column>
        <el-table-column :label="t('scada.graphicsSlotLabel')">
          <template #default="{ row }"><el-input v-model="row.label" size="small" /></template>
        </el-table-column>
        <el-table-column width="70">
          <template #default="{ $index }"><el-button size="small" text @click="removeSlot($index)">{{ t('scada.graphicsRemove') }}</el-button></template>
        </el-table-column>
      </el-table>

      <div class="subhead">{{ t('scada.graphicsElements') }}<el-button size="small" @click="addElement">{{ t('scada.graphicsAdd') }}</el-button></div>
      <el-table :data="elements" size="small">
        <el-table-column :label="t('scada.graphicsElementKey')" width="110">
          <template #default="{ row }"><el-input v-model="row.key" size="small" /></template>
        </el-table-column>
        <el-table-column :label="t('scada.graphicsElementText')">
          <template #default="{ row }"><el-input v-model="row.text" size="small" :placeholder="'${tag}'" /></template>
        </el-table-column>
        <el-table-column :label="t('scada.graphicsElementFill')" width="120">
          <template #default="{ row }"><el-input v-model="row.fill" size="small" /></template>
        </el-table-column>
        <el-table-column width="70">
          <template #default="{ $index }"><el-button size="small" text @click="removeElement($index)">{{ t('scada.graphicsRemove') }}</el-button></template>
        </el-table-column>
      </el-table>
    </div>

    <div class="panel">
      <div class="panel-head">
        <span>{{ t('scada.graphicsInstances') }}</span>
        <el-button size="small" @click="addInstance">{{ t('scada.graphicsAddInstance') }}</el-button>
      </div>
      <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon />
      <div v-for="(row, index) in instances" :key="row.id" class="instance">
        <div class="instance-head">
          <el-input v-model="row.name" size="small" style="width: 140px" />
          <el-button size="small" text @click="removeInstance(index)">{{ t('scada.graphicsRemove') }}</el-button>
        </div>
        <div class="bindings">
          <div v-for="slot in slotNames" :key="slot" class="binding">
            <span class="slot-name">{{ slot }}</span>
            <el-input v-model="row.bindings[slot]" size="small" />
          </div>
        </div>
        <div class="rendered">
          <div v-for="element in resolvedRows[index]?.elements ?? []" :key="element.key" class="rendered-item">
            <span class="shape" :style="{ background: element.fill }" />
            <span>{{ element.text }}</span>
          </div>
          <el-tag v-if="resolvedRows[index]?.stale" size="small" type="warning">{{ t('scada.graphicsStale') }}</el-tag>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.graphics-template {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}
.panel {
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  padding: 12px;
}
.panel-head,
.subhead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  font-weight: 600;
}
.subhead {
  margin-top: 12px;
  font-weight: 500;
}
.grid {
  display: grid;
  grid-template-columns: 1fr 1fr auto;
  gap: 8px;
  align-items: center;
}
.version {
  font-family: monospace;
  color: var(--el-text-color-secondary);
}
.instance {
  border: 1px dashed var(--el-border-color);
  border-radius: 6px;
  padding: 8px;
  margin-bottom: 8px;
}
.instance-head {
  display: flex;
  justify-content: space-between;
  margin-bottom: 6px;
}
.bindings {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  margin-bottom: 6px;
}
.binding {
  display: flex;
  align-items: center;
  gap: 6px;
}
.slot-name {
  font-family: monospace;
  color: var(--el-text-color-secondary);
  min-width: 48px;
}
.rendered {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.rendered-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.shape {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  display: inline-block;
}
</style>
