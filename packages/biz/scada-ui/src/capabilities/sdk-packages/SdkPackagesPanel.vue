<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '../../host/i18n'
import {
  COMPONENT_CAPABILITIES,
  COMPONENT_KINDS,
  createComponentRegistry,
  createGalleryRegistry,
  defineDriverPackage,
  packageCatalog,
  runDriverParse
} from './sdk-packages.mjs'

const { t } = useI18n()

const catalog = packageCatalog()

// 组件开发包
const componentRegistry = createComponentRegistry()
const componentCode = ref('FlowPoint')
const componentKind = ref(COMPONENT_KINDS.DATABASE)
const componentCapabilities = ref<string[]>(['FRAMEWORK', 'STORAGE'])
const componentProperties = ref('unit:string')
const componentMethods = ref('reset:void')
const componentLog = ref<string[]>([])

function parseMembers(text: string) {
  const result: Record<string, { type?: string; returns?: string }> = {}
  for (const pair of text.split(',').map((item) => item.trim()).filter(Boolean)) {
    const [name, type] = pair.split(':')
    if (name) result[name.trim()] = { type: (type ?? 'any').trim(), returns: (type ?? 'any').trim() }
  }
  return result
}

const scriptMembers = computed(() => {
  try {
    return componentRegistry.scriptMembers(componentCode.value)
  } catch {
    return null
  }
})

function registerComponent() {
  try {
    componentRegistry.register({
      code: componentCode.value,
      kind: componentKind.value,
      capabilities: componentCapabilities.value,
      properties: parseMembers(componentProperties.value),
      methods: parseMembers(componentMethods.value)
    })
    componentLog.value.unshift(`${t('scada.sdkRegistered')} ${componentCode.value}`)
  } catch (cause) {
    componentLog.value.unshift(`${t('scada.sdkError')}：${cause instanceof Error ? cause.message : String(cause)}`)
  }
}

// 图库开发包
const gallery = createGalleryRegistry()
const galleryCode = ref('tank')
const galleryName = ref('储罐')
const galleryBindings = ref('tag,level')
const galleryLog = ref<string[]>([])

function addGallery() {
  try {
    gallery.define({
      code: galleryCode.value,
      name: galleryName.value,
      primitives: [{ shape: 'rect', fill: '#888' }, { shape: 'text', text: '${tag}' }],
      bindings: galleryBindings.value.split(',').map((item) => item.trim()).filter(Boolean)
    })
    galleryLog.value.unshift(`${t('scada.sdkGalleryAdded')} ${galleryName.value}`)
  } catch (cause) {
    galleryLog.value.unshift(`${t('scada.sdkError')}：${cause instanceof Error ? cause.message : String(cause)}`)
  }
}

// 驱动开发包
const driverCode = ref('VENDOR_FLOW')
const driverProtocol = ref('flow-v1')
const driverLog = ref<string[]>([])

function runDriver() {
  try {
    const driver = defineDriverPackage({ code: driverCode.value, protocol: driverProtocol.value, parse: (frame: any) => [{ key: 'flow', value: frame }] })
    const readings = runDriverParse(driver, 42)
    driverLog.value.unshift(`${t('scada.sdkDriverParsed')} ${JSON.stringify(readings)}`)
  } catch (cause) {
    driverLog.value.unshift(`${t('scada.sdkError')}：${cause instanceof Error ? cause.message : String(cause)}`)
  }
}

const galleryItems = ref<{ code: string; name: string; primitives: number; bindings: string[] }[]>([])
function refreshGallery() {
  galleryItems.value = gallery.list()
}
</script>

<template>
  <div class="sdk-packages">
    <div class="panel">
      <div class="panel-head">{{ t('scada.sdkCatalog') }}</div>
      <el-table :data="catalog" size="small">
        <el-table-column prop="label" :label="t('scada.serviceName')" width="130" />
        <el-table-column prop="desc" :label="t('scada.sdkDesc')" />
      </el-table>
      <div class="subhead">{{ t('scada.sdkComponentKinds') }}</div>
      <el-tag v-for="value in Object.values(COMPONENT_KINDS)" :key="value" size="small" class="tag">{{ value }}</el-tag>
      <div class="subhead">{{ t('scada.sdkComponentCaps') }}</div>
      <el-tag v-for="value in COMPONENT_CAPABILITIES" :key="value" size="small" type="info" class="tag">{{ value }}</el-tag>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.sdkComponent') }}</div>
      <div class="field"><span>{{ t('scada.driverCode') }}</span><el-input v-model="componentCode" size="small" class="mono" /></div>
      <div class="field"><span>{{ t('scada.driverCategory') }}</span>
        <el-select v-model="componentKind" size="small"><el-option v-for="value in Object.values(COMPONENT_KINDS)" :key="value" :value="value" :label="value" /></el-select>
      </div>
      <div class="field"><span>{{ t('scada.sdkProps') }}</span><el-input v-model="componentProperties" size="small" class="mono" :placeholder="'unit:string'" /></div>
      <div class="field"><span>{{ t('scada.sdkMethods') }}</span><el-input v-model="componentMethods" size="small" class="mono" :placeholder="'reset:void'" /></div>
      <el-button size="small" type="primary" @click="registerComponent">{{ t('scada.sdkRegisterComponent') }}</el-button>
      <div v-if="scriptMembers" class="mono box">
        {{ t('scada.sdkScriptMembers') }}：{{ scriptMembers.properties.map((item) => item.name).join(',') || '—' }} · {{ scriptMembers.methods.map((item) => item.name).join(',') || '—' }}
      </div>
      <div class="list mono"><div v-for="(item, index) in componentLog" :key="index">{{ item }}</div></div>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.sdkGallery') }}</div>
      <div class="field"><span>{{ t('scada.driverCode') }}</span><el-input v-model="galleryCode" size="small" class="mono" /></div>
      <div class="field"><span>{{ t('scada.driverCategory') }}</span><el-input v-model="galleryName" size="small" /></div>
      <div class="field"><span>{{ t('scada.sdkBindings') }}</span><el-input v-model="galleryBindings" size="small" class="mono" /></div>
      <div class="row">
        <el-button size="small" type="primary" @click="addGallery(); refreshGallery()">{{ t('scada.sdkAddGallery') }}</el-button>
        <el-button size="small" @click="refreshGallery">{{ t('scada.sdkRefresh') }}</el-button>
      </div>
      <div class="list mono">
        <div v-for="item in galleryItems" :key="item.code">{{ item.name }}（{{ item.primitives }} 图元 · {{ item.bindings.join('、') || t('scada.sdkNoBinding') }}）</div>
        <div v-for="(item, index) in galleryLog" :key="'log' + index">{{ item }}</div>
      </div>

      <div class="subhead">{{ t('scada.sdkDriver') }}</div>
      <div class="field"><span>{{ t('scada.driverCode') }}</span><el-input v-model="driverCode" size="small" class="mono" /></div>
      <div class="field"><span>{{ t('scada.serviceProtocol') }}</span><el-input v-model="driverProtocol" size="small" class="mono" /></div>
      <el-button size="small" @click="runDriver">{{ t('scada.sdkRunDriver') }}</el-button>
      <div class="list mono"><div v-for="(item, index) in driverLog" :key="'d' + index">{{ item }}</div></div>
    </div>
  </div>
</template>

<style scoped>
.sdk-packages {
  display: grid;
  grid-template-columns: 1fr 1.2fr 1.2fr;
  gap: 16px;
}
.panel {
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  padding: 12px;
}
.panel-head {
  font-weight: 600;
  margin-bottom: 8px;
}
.subhead {
  margin: 12px 0 6px;
  font-weight: 500;
}
.field {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}
.field > span {
  min-width: 72px;
  color: var(--el-text-color-secondary);
}
.row {
  display: flex;
  gap: 8px;
  margin: 8px 0;
}
.tag {
  margin: 0 4px 4px 0;
}
.box {
  background: var(--el-fill-color-light);
  border-radius: 6px;
  padding: 6px 8px;
  font-size: 12px;
  margin-top: 8px;
  word-break: break-all;
}
.list {
  max-height: 160px;
  overflow: auto;
  font-size: 12px;
  margin-top: 8px;
}
.mono {
  font-family: monospace;
}
</style>
