<script setup lang="ts">
import { UiButton, UiTag, UiAlert, UiSwitch, UiInput } from '@zjarlin/ui-overlay'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { BrowserAction, BrowserControl } from './browser-control'

const props = defineProps<{
  modelValue: boolean
  control: BrowserControl
  aiSupported?: boolean
  locale?: string
}>()
const emit = defineEmits<{ 'update:modelValue': [visible: boolean] }>()

const active = computed(() => props.control.active.value)
const agentEnabled = computed(() => props.control.agentEnabled.value)
const autoApprove = computed({
  get: () => props.control.autoApprove.value,
  set: (value: boolean) => { props.control.autoApprove.value = value },
})
const page = computed(() => props.control.page.value)
const cursor = computed(() => props.control.cursor.value)
const approval = computed(() => props.control.approval.value)
const error = computed(() => props.control.error.value)
const busy = computed(() => props.control.busy.value)
const aiSupported = computed(() => props.aiSupported !== false)

const text = computed(() => props.locale?.startsWith('en')
  ? {
      title: 'Browser control',
      notStarted: 'Not started',
      aiReady: 'AI control on',
      executing: 'Running',
      manual: 'View only',
      stop: 'Stop',
      collapse: 'Collapse',
      consentTitle: 'Browser control uses a separate isolated browser window',
      consentDescription: 'The assistant captures that page and reads its visible controls as DOM references. Keep sensitive accounts out of this browser window.',
      cancel: 'Cancel',
      start: 'Start browser control',
      allowAi: 'Allow AI to control this browser',
      autoApprove: 'Auto-allow ordinary actions',
      address: 'Open address',
      open: 'Open',
      manualHint: 'The browser window stays usable on its own. AI clicks and types through DOM references without moving the system mouse.',
      piHint: 'AI control requires the Pi Agent protocol. The page preview still works.',
      loading: 'Getting the browser picture…',
      pointerHint: 'DOM click · Virtual pointer only',
      approvalTitle: 'Approve this browser action',
      approvalDescription: 'The model requests this action in the controlled browser:',
      reject: 'Reject',
      approve: 'Allow',
      navigate: 'Open page',
      click: 'Click element',
      type: 'Type into element',
      press: 'Press key',
      scroll: 'Scroll',
      back: 'Go back',
      forward: 'Go forward',
      reload: 'Reload',
      wait: 'Wait',
      current: 'Current page',
      invalidAddress: 'Enter a valid http/https address',
      previewAlt: 'Controlled browser page screenshot',
    }
  : {
      title: '浏览器操控',
      notStarted: '未开启',
      aiReady: 'AI 可操作',
      executing: '执行中',
      manual: '仅预览',
      stop: '停止操控',
      collapse: '收起',
      consentTitle: '浏览器操控会打开一个独立的隔离浏览器窗口',
      consentDescription: '助手会截取这个页面，并读取可见控件作为 DOM 引用。请不要在这个浏览器窗口里登录敏感账号。',
      cancel: '取消',
      start: '开启浏览器操控',
      allowAi: '允许 AI 操作浏览器',
      autoApprove: '普通操作免逐次确认',
      address: '打开网址',
      open: '打开',
      manualHint: '独立浏览器窗口可以正常使用；AI 通过 DOM 引用点击和输入，不会移动系统鼠标。',
      piHint: 'AI 操控需要 Pi Agent 协议；当前仍可查看页面。',
      loading: '正在获取浏览器画面…',
      pointerHint: 'DOM 点击 · 仅显示虚拟指针',
      approvalTitle: '确认这条浏览器操作',
      approvalDescription: '模型请求在受控浏览器里执行：',
      reject: '拒绝',
      approve: '允许执行',
      navigate: '打开网页',
      click: '点击元素',
      type: '输入文本',
      press: '按键',
      scroll: '滚动',
      back: '后退',
      forward: '前进',
      reload: '刷新',
      wait: '等待',
      current: '当前页面',
      invalidAddress: '请输入有效的 http/https 网址',
      previewAlt: '受控浏览器页面截图',
    })

const snapshot = ref('')
const previewNote = ref('')
const address = ref('')
const tapPulse = ref(false)
let lastPageUrl = ''
let snapshotTimer: number | undefined
let captureBusy = false
let tapTimer: number | undefined
const currentViewport = ref({ width: 1280, height: 800 })

const ratio = computed(() => currentViewport.value.width > 0 && currentViewport.value.height > 0
  ? currentViewport.value.width / currentViewport.value.height
  : 16 / 10)
const screenStyle = computed(() => ({ '--browser-screen-ratio': String(ratio.value) }))
const cursorStyle = computed(() => ({
  left: `${cursor.value.x / 10}%`,
  top: `${cursor.value.y / 10}%`,
}))
const statusText = computed(() => {
  if (!active.value) return text.value.notStarted
  if (agentEnabled.value) return busy.value ? text.value.executing : text.value.aiReady
  return text.value.manual
})

function stopPolling() {
  if (snapshotTimer !== undefined) {
    window.clearInterval(snapshotTimer)
    snapshotTimer = undefined
  }
  captureBusy = false
}

async function tick() {
  if (!active.value || !props.modelValue || captureBusy || busy.value) return
  captureBusy = true
  try {
    const captured = await props.control.capture()
    snapshot.value = captured.image
    currentViewport.value = captured.viewport
    const previousUrl = lastPageUrl
    lastPageUrl = captured.page.url
    if (address.value === '' || address.value === previousUrl) address.value = lastPageUrl
    previewNote.value = ''
  } catch (reason) {
    if (reason instanceof Error && reason.name !== 'AbortError') previewNote.value = reason.message
  } finally {
    captureBusy = false
  }
}

async function startPolling() {
  stopPolling()
  if (!active.value || !props.modelValue) return
  await tick()
  snapshotTimer = window.setInterval(() => { void tick() }, 800)
}

async function startSession() {
  await props.control.start()
}

async function stopSession(close = true) {
  stopPolling()
  snapshot.value = ''
  previewNote.value = ''
  await props.control.stop()
  if (close) emit('update:modelValue', false)
}

function closePanel() {
  void stopSession(true)
}

function setAgent(value: boolean | string | number) {
  if (!aiSupported.value) return
  void props.control.setAgentEnabled(Boolean(value))
}

function normalizeAddress(value: string) {
  const trimmed = value.trim()
  if (!trimmed) throw new Error(text.value.invalidAddress)
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
}

async function openAddress() {
  try {
    const url = normalizeAddress(address.value)
    await props.control.act({ action: 'navigate', url, effect: 'none' }, 'manual')
    await tick()
  } catch (reason) {
    if (reason instanceof Error && reason.name !== 'AbortError') previewNote.value = reason.message
  }
}

function describeAction(action: BrowserAction) {
  if (action.action === 'navigate') return `${text.value.navigate}：${action.url || ''}`
  if (action.action === 'click') return `${text.value.click}：${action.ref || ''}`
  if (action.action === 'type') {
    const value = (action.text || '').replace(/\s+/g, ' ').trim()
    return `${text.value.type}：${action.ref || ''} → ${value.length > 120 ? `${value.slice(0, 120)}…` : value}`
  }
  if (action.action === 'press') return `${text.value.press}：${action.key || ''}`
  if (action.action === 'scroll') return `${text.value.scroll}：${action.dy ?? 0}`
  const labels: Record<string, string> = {
    back: text.value.back,
    forward: text.value.forward,
    reload: text.value.reload,
    wait: text.value.wait,
  }
  return labels[action.action] || action.action
}

watch(
  () => props.modelValue,
  (visible) => {
    if (!visible) {
      stopPolling()
      if (active.value) void props.control.stop()
      return
    }
    if (active.value) void startPolling()
  },
  { immediate: true },
)
watch(active, (value) => {
  if (value && props.modelValue) void startPolling()
  else stopPolling()
})
watch(() => props.control.tapCount.value, () => {
  tapPulse.value = false
  window.requestAnimationFrame(() => {
    tapPulse.value = true
    if (tapTimer !== undefined) window.clearTimeout(tapTimer)
    tapTimer = window.setTimeout(() => { tapPulse.value = false }, 180)
  })
})
watch(error, (value) => {
  if (value) previewNote.value = value
})

onBeforeUnmount(() => {
  stopPolling()
  if (tapTimer !== undefined) window.clearTimeout(tapTimer)
  if (props.control.active.value) void props.control.stop()
})
</script>

<template>
  <Teleport to="body">
    <section v-if="modelValue" class="browser-control-layer" role="dialog" aria-modal="true" :aria-label="text.title">
      <header class="browser-control-header">
        <div class="browser-control-title">
          <strong>{{ text.title }}</strong>
          <UiTag size="small" effect="plain">{{ statusText }}</UiTag>
          <span v-if="page.title || page.url" class="browser-control-page" :title="page.url">
            {{ page.title || page.url }}
          </span>
        </div>
        <div class="browser-control-actions">
          <UiButton v-if="active" size="small" @click="stopSession(false)">{{ text.stop }}</UiButton>
          <UiButton size="small" @click="closePanel">{{ text.collapse }}</UiButton>
        </div>
      </header>

      <div v-if="!active" class="browser-control-consent">
        <UiAlert
          type="warning"
          :closable="false"
          show-icon
          :title="text.consentTitle"
          :description="text.consentDescription"
        />
        <div class="browser-control-consent-actions">
          <UiButton @click="closePanel">{{ text.cancel }}</UiButton>
          <UiButton type="primary" :loading="busy" data-testid="browser-control-start" @click="startSession">
            {{ text.start }}
          </UiButton>
        </div>
      </div>

      <template v-else>
        <div class="browser-control-toolbar">
          <label class="browser-control-switch">
            <span>{{ text.allowAi }}</span>
            <UiSwitch :model-value="agentEnabled" :loading="busy" :disabled="!aiSupported" @change="setAgent" />
          </label>
          <label class="browser-control-switch">
            <span>{{ text.autoApprove }}</span>
            <UiSwitch v-model="autoApprove" :disabled="!agentEnabled" />
          </label>
          <form class="browser-control-address" @submit.prevent="openAddress">
            <UiInput v-model="address" size="small" :aria-label="text.address" :placeholder="text.address" clearable />
            <UiButton size="small" type="primary" native-type="submit" :loading="busy">{{ text.open }}</UiButton>
          </form>
        </div>
        <p class="browser-control-hint">{{ text.manualHint }}</p>
        <p v-if="!aiSupported" class="browser-control-hint">{{ text.piHint }}</p>

        <div class="browser-control-stage">
          <div class="browser-control-screen" :style="screenStyle">
            <img v-if="snapshot" class="browser-control-media" :src="snapshot" :alt="text.previewAlt" />
            <div v-else class="browser-control-empty"><span>{{ text.loading }}</span></div>
            <div
              v-if="cursor.visible"
              class="browser-virtual-pointer"
              :class="{ 'is-tap': tapPulse }"
              :style="cursorStyle"
              aria-hidden="true"
            >
              <svg viewBox="12 20 102 80"><path d="M18 87 65 29q4-5 7 1l37 57-38-24z" /></svg>
            </div>
            <span class="browser-control-pointer-hint">{{ text.pointerHint }}</span>
          </div>
        </div>

        <p v-if="previewNote" class="browser-control-note" role="status">{{ previewNote }}</p>

        <div v-if="approval" class="browser-control-approval" role="alertdialog" aria-modal="true">
          <div class="browser-control-approval-card">
            <h3>{{ text.approvalTitle }}</h3>
            <p>{{ text.approvalDescription }}</p>
            <p class="browser-control-approval-action">{{ describeAction(approval) }}</p>
            <div class="browser-control-approval-actions">
              <UiButton @click="control.reject()">{{ text.reject }}</UiButton>
              <UiButton type="primary" data-testid="browser-control-approve" @click="control.approve()">{{ text.approve }}</UiButton>
            </div>
          </div>
        </div>
      </template>
    </section>
  </Teleport>
</template>

<style scoped>
.browser-control-layer {
  position: fixed;
  inset: 0;
  z-index: 1990;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  background: color-mix(in srgb, var(--el-bg-color, #fff) 80%, #0f172a 20%);
  color: var(--el-text-color-primary, #172033);
  font: 13px/1.5 system-ui, sans-serif;
}
.browser-control-header,
.browser-control-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 36px;
  padding: 6px 10px;
  border: 1px solid var(--el-border-color, #d5dbe5);
  border-radius: 10px;
  background: var(--el-bg-color-overlay, #fff);
  box-shadow: 0 8px 24px #00000014;
}
.browser-control-header { justify-content: space-between; }
.browser-control-title,
.browser-control-actions,
.browser-control-switch { display: inline-flex; align-items: center; gap: 7px; }
.browser-control-page {
  max-width: 42vw;
  overflow: hidden;
  color: var(--el-text-color-secondary, #667085);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.browser-control-actions { flex: 0 0 auto; }
.browser-control-toolbar { flex-wrap: wrap; }
.browser-control-switch span { white-space: nowrap; }
.browser-control-address {
  display: flex;
  flex: 1 1 260px;
  gap: 6px;
  min-width: 240px;
}
.browser-control-hint {
  margin: 0;
  padding: 0 4px;
  color: var(--el-text-color-secondary, #667085);
  font-size: 12px;
}
.browser-control-stage {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  align-items: center;
  justify-content: center;
}
.browser-control-screen {
  --browser-screen-ratio: 1.6;
  position: relative;
  height: min(100%, calc((100vw - 24px) / var(--browser-screen-ratio)));
  max-width: 100%;
  overflow: hidden;
  border: 1px solid var(--el-border-color-dark, #b8c0cc);
  border-radius: 12px;
  background: #10151d;
  box-shadow: 0 18px 52px #00000042;
  aspect-ratio: var(--browser-screen-ratio);
}
.browser-control-media {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: fill;
  user-select: none;
}
.browser-control-empty {
  display: grid;
  width: 100%;
  height: 100%;
  place-items: center;
  color: #dbe4ef;
}
.browser-virtual-pointer {
  position: absolute;
  z-index: 3;
  width: 34px;
  height: 34px;
  margin: -2px 0 0 -16px;
  pointer-events: none;
  filter: drop-shadow(0 0 7px #2b7de955) drop-shadow(0 0 18px #2b7de94d);
  transition: left 100ms linear, top 100ms linear;
}
.browser-virtual-pointer svg {
  width: 34px;
  overflow: visible;
  transform: rotate(-38deg);
  transform-origin: 50% 20%;
}
.browser-virtual-pointer path {
  fill: color-mix(in srgb, var(--el-color-primary, #2b7de9) 82%, transparent);
  stroke: var(--el-bg-color-overlay, #fff);
  stroke-linejoin: round;
  stroke-width: 7;
}
.browser-virtual-pointer.is-tap svg { animation: browser-pointer-tap 160ms ease-out; }
@keyframes browser-pointer-tap {
  50% { transform: rotate(-38deg) scale(0.78); }
}
.browser-control-pointer-hint {
  position: absolute;
  left: 10px;
  bottom: 10px;
  padding: 4px 8px;
  border-radius: 6px;
  background: #0f172acc;
  color: #fff;
  font-size: 12px;
  pointer-events: none;
}
.browser-control-consent {
  display: grid;
  flex: 1 1 auto;
  max-width: 720px;
  margin: 10vh auto auto;
  gap: 18px;
}
.browser-control-consent-actions,
.browser-control-approval-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.browser-control-note {
  position: absolute;
  left: 50%;
  top: 74px;
  max-width: min(720px, calc(100vw - 48px));
  margin: 0;
  padding: 7px 12px;
  border-radius: 8px;
  background: var(--el-bg-color-overlay, #fff);
  color: var(--el-text-color-regular, #4b5563);
  box-shadow: 0 8px 24px #0000001f;
  transform: translateX(-50%);
  overflow-wrap: anywhere;
}
.browser-control-approval {
  position: fixed;
  inset: 0;
  z-index: 4;
  display: grid;
  place-items: center;
  padding: 24px;
  background: #0f172a66;
}
.browser-control-approval-card {
  width: min(520px, calc(100vw - 32px));
  padding: 18px 20px;
  border: 1px solid var(--el-border-color, #d5dbe5);
  border-radius: 12px;
  background: var(--el-bg-color-overlay, #fff);
  box-shadow: 0 24px 64px #00000052;
}
.browser-control-approval-card h3 { margin: 0 0 8px; font-size: 16px; }
.browser-control-approval-card p { margin: 0 0 8px; }
.browser-control-approval-action {
  padding: 10px;
  border-radius: 8px;
  background: var(--el-fill-color-light, #f4f6f9);
  overflow-wrap: anywhere;
}
@media (prefers-reduced-motion: reduce) {
  .browser-virtual-pointer { transition: none; }
  .browser-virtual-pointer.is-tap svg { animation: none; }
}
</style>
