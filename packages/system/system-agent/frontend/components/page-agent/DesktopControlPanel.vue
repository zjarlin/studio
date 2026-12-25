<script setup lang="ts">
import { UiButton, UiTag, UiAlert, UiSwitch } from '@zjarlin/ui-overlay'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import type { DesktopAction, DesktopControl } from './desktop-control'

const props = defineProps<{
  modelValue: boolean
  control: DesktopControl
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
const capabilities = computed(() => props.control.capabilities.value)
const bounds = computed(() => props.control.bounds.value)
const cursor = computed(() => props.control.cursor.value)
const approval = computed(() => props.control.approval.value)
const error = computed(() => props.control.error.value)
const busy = computed(() => props.control.busy.value)
const aiSupported = computed(() => props.aiSupported !== false)
const text = computed(() => props.locale?.startsWith('en')
  ? {
      title: 'Live desktop control',
      notStarted: 'Not started',
      aiReady: 'AI control on',
      executing: 'Running',
      manual: 'Manual only',
      live: 'Live',
      snapshot: 'Snapshots',
      stop: 'Stop control',
      collapse: 'Collapse',
      consentTitle: 'Desktop control captures the primary screen and injects mouse and keyboard input',
      consentDescription: 'After you confirm, the page assistant gains the system capabilities you allow. Screenshots are sent with assistant requests to the selected model. Close sensitive windows first.',
      cancel: 'Cancel',
      start: 'Start live desktop view and control',
      allowAi: 'Allow AI to control the desktop',
      autoApprove: 'Auto-allow ordinary actions',
      manualHint: 'Click the view to send mouse input through to the real window. Once a target window is active, type directly.',
      piHint: 'AI control requires the Pi Agent protocol. Manual takeover still works.',
      noPassthrough: 'This window cannot pass mouse input through; desktop actions are disabled',
      noProtection: 'This system cannot exclude the assistant window from screen capture',
      loadingScreen: 'Getting the desktop picture…',
      pointerHint: 'Click · Double-click · Right-click · Wheel',
      approvalTitle: 'Approve this desktop batch',
      approvalDescription: 'The model requests these actions on the primary screen:',
      reject: 'Reject',
      approve: 'Allow',
      move: 'Move pointer',
      click: 'Click',
      doubleClick: 'Double-click',
      rightClick: 'Right-click',
      wait: 'Wait',
      type: 'Type text',
      press: 'Press key',
      open: 'Open',
      scroll: 'Scroll',
      videoUnavailable: 'Live video unavailable',
    }
  : {
      title: '桌面实时操控',
      notStarted: '未开启',
      aiReady: 'AI 可操作',
      executing: '执行中',
      manual: '仅手动接管',
      live: '实时画面',
      snapshot: '抓帧刷新',
      stop: '停止操控',
      collapse: '收起',
      consentTitle: '桌面操控会截取当前主屏幕，并注入鼠标与键盘事件',
      consentDescription: '开启后，页面助手会获得你显式允许的系统级能力。截图会随页面助手请求发送给当前模型；敏感窗口请先关闭。',
      cancel: '取消',
      start: '开启桌面实时画面与控制',
      allowAi: '允许 AI 操作桌面',
      autoApprove: '普通操作免逐批确认',
      manualHint: '点击画面后，鼠标会穿透到真实窗口；目标窗口激活后可直接键入。',
      piHint: 'AI 操控需要 Pi Agent 协议；当前仍可手动接管。',
      noPassthrough: '当前窗口不支持鼠标输入穿透，桌面动作已被禁用',
      noProtection: '当前系统无法把助手窗口从截屏中排除，截图中可能包含助手自身',
      loadingScreen: '正在获取桌面画面…',
      pointerHint: '单击 · 双击 · 右键 · 滚轮',
      approvalTitle: '确认这批桌面操作',
      approvalDescription: '模型请求在当前主屏幕执行以下动作：',
      reject: '拒绝',
      approve: '允许执行',
      move: '移动鼠标',
      click: '单击',
      doubleClick: '双击',
      rightClick: '右键',
      wait: '等待',
      type: '输入文本',
      press: '按键',
      open: '打开',
      scroll: '滚动',
      videoUnavailable: '实时视频不可用',
    })

const screenRef = ref<HTMLElement>()
const videoRef = ref<HTMLVideoElement>()
const previewKind = ref<'none' | 'live' | 'snapshot'>('none')
const previewNote = ref('')
const snapshot = ref('')
const tapPulse = ref(false)
let previewStream: MediaStream | undefined
let snapshotTimer: number | undefined
let snapshotBusy = false
let tapTimer: number | undefined
let clickTimer: number | undefined
let wheelAt = 0

const ratio = computed(() => {
  const value = bounds.value
  return value ? Math.max(0.1, value.width / Math.max(1, value.height)) : 16 / 9
})
const screenStyle = computed(() => ({ '--desktop-screen-ratio': String(ratio.value) }))
const cursorStyle = computed(() => ({
  left: `${cursor.value.x / 10}%`,
  top: `${cursor.value.y / 10}%`,
}))
const statusText = computed(() => {
  if (!active.value) return text.value.notStarted
  if (agentEnabled.value) return busy.value ? text.value.executing : text.value.aiReady
  return text.value.manual
})

function stopPreview() {
  if (snapshotTimer !== undefined) {
    window.clearInterval(snapshotTimer)
    snapshotTimer = undefined
  }
  snapshotBusy = false
  if (previewStream) {
    for (const track of previewStream.getTracks()) track.stop()
    previewStream = undefined
  }
  if (videoRef.value) videoRef.value.srcObject = null
  snapshot.value = ''
  previewKind.value = 'none'
  previewNote.value = ''
}

async function startSnapshotFallback() {
  if (!active.value || !props.modelValue) return
  previewKind.value = 'snapshot'
  const tick = async () => {
    if (snapshotBusy || previewKind.value !== 'snapshot' || !active.value) return
    snapshotBusy = true
    try {
      const shot = await props.control.capture()
      if (previewKind.value === 'snapshot' && active.value) snapshot.value = shot.image
    } catch (reason) {
      if (reason instanceof Error && reason.name !== 'AbortError') previewNote.value = reason.message
    } finally {
      snapshotBusy = false
    }
  }
  await tick()
  snapshotTimer = window.setInterval(() => { void tick() }, 700)
}

async function attachPreview() {
  stopPreview()
  if (!active.value || !props.modelValue) return
  if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getDisplayMedia) {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 15, max: 30 } },
        audio: false,
      })
      if (!active.value || !props.modelValue) {
        for (const track of stream.getTracks()) track.stop()
        return
      }
      previewStream = stream
      previewKind.value = 'live'
      await nextTick()
      if (videoRef.value) {
        videoRef.value.srcObject = stream
        await videoRef.value.play().catch(() => {})
      }
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        if (previewStream === stream) {
          previewStream = undefined
          void startSnapshotFallback()
        }
      }, { once: true })
      return
    } catch (reason) {
      previewNote.value = reason instanceof Error
        ? `${text.value.videoUnavailable}：${reason.message}`
        : text.value.videoUnavailable
    }
  }
  await startSnapshotFallback()
}

async function startSession() {
  await props.control.start()
}

async function stopSession(close = true) {
  await props.control.stop()
  stopPreview()
  if (close) emit('update:modelValue', false)
}

function closePanel() {
  void stopSession(true)
}

function setAgent(value: boolean | string | number) {
  if (!aiSupported.value) return
  void props.control.setAgentEnabled(Boolean(value))
}

function normalizedPoint(event: MouseEvent | WheelEvent) {
  const rect = screenRef.value?.getBoundingClientRect()
  if (!rect || rect.width <= 0 || rect.height <= 0) return undefined
  return {
    x: Math.max(0, Math.min(1000, Math.round(((event.clientX - rect.left) * 1000) / rect.width))),
    y: Math.max(0, Math.min(1000, Math.round(((event.clientY - rect.top) * 1000) / rect.height))),
  }
}

async function manualAction(steps: DesktopAction[]) {
  try {
    await props.control.act(steps, 'manual')
  } catch {
    // 控制桥已经把失败原因显示在面板内，不重复弹窗。
  }
}

function sendPointerAction(action: 'click' | 'double_click' | 'right_click', event: MouseEvent) {
  const point = normalizedPoint(event)
  if (!point || !active.value) return
  props.control.moveCursor(point.x, point.y)
  void manualAction([{ action, x: point.x, y: point.y, effect: 'none' }])
}

function onScreenClick(event: MouseEvent) {
  if (!active.value) return
  screenRef.value?.focus({ preventScroll: true })
  if (event.detail >= 2) return
  const point = normalizedPoint(event)
  if (!point) return
  if (clickTimer !== undefined) window.clearTimeout(clickTimer)
  clickTimer = window.setTimeout(() => {
    clickTimer = undefined
    props.control.moveCursor(point.x, point.y)
    void manualAction([{ action: 'click', x: point.x, y: point.y, effect: 'none' }])
  }, 180)
}

function onScreenDoubleClick(event: MouseEvent) {
  if (clickTimer !== undefined) {
    window.clearTimeout(clickTimer)
    clickTimer = undefined
  }
  sendPointerAction('double_click', event)
}

function onScreenContextMenu(event: MouseEvent) {
  event.preventDefault()
  sendPointerAction('right_click', event)
}

function onScreenWheel(event: WheelEvent) {
  if (!active.value) return
  event.preventDefault()
  const now = performance.now()
  if (now - wheelAt < 90) return
  wheelAt = now
  const point = normalizedPoint(event)
  if (!point) return
  const amount = Math.sign(event.deltaY) * Math.max(30, Math.min(1200, Math.round(Math.abs(event.deltaY))))
  props.control.moveCursor(point.x, point.y)
  void manualAction([{ action: 'scroll', x: point.x, y: point.y, dy: amount, effect: 'none' }])
}

function describeStep(step: DesktopAction) {
  const position = step.x !== undefined && step.y !== undefined ? ` (${step.x}, ${step.y})` : ''
  if (step.action === 'type') {
    const value = (step.text || '').replace(/\s+/g, ' ').trim()
    return `${text.value.type}：${value.length > 160 ? `${value.slice(0, 160)}…` : value}`
  }
  if (step.action === 'press') return `${text.value.press}：${step.text || ''}`
  if (step.action === 'open') return `${text.value.open}：${step.text || ''}`
  if (step.action === 'scroll') return `${text.value.scroll}：${step.dy ?? 0}`
  const labels: Record<string, string> = {
    move: text.value.move,
    click: text.value.click,
    double_click: text.value.doubleClick,
    right_click: text.value.rightClick,
    wait: text.value.wait,
  }
  return `${labels[step.action] || step.action}${position}`
}

watch(
  () => props.modelValue,
  (visible) => {
    if (!visible) {
      stopPreview()
      if (active.value) void props.control.stop()
      return
    }
    if (active.value) void attachPreview()
  },
  { immediate: true },
)
watch(active, (value) => {
  if (value && props.modelValue) void attachPreview()
  else stopPreview()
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
  stopPreview()
  if (clickTimer !== undefined) window.clearTimeout(clickTimer)
  if (tapTimer !== undefined) window.clearTimeout(tapTimer)
  if (props.control.active.value) void props.control.stop()
})
</script>

<template>
  <Teleport to="body">
    <section
      v-if="modelValue"
      class="desktop-control-layer"
      role="dialog"
      aria-modal="true"
      :aria-label="text.title"
    >
      <header class="desktop-control-header">
        <div class="desktop-control-title">
          <strong>{{ text.title }}</strong>
          <UiTag size="small" effect="plain">{{ statusText }}</UiTag>
          <UiTag v-if="previewKind === 'live'" size="small" type="success" effect="plain">{{ text.live }}</UiTag>
          <UiTag v-else-if="previewKind === 'snapshot'" size="small" type="warning" effect="plain">{{ text.snapshot }}</UiTag>
        </div>
        <div class="desktop-control-actions">
          <UiButton v-if="active" size="small" @click="stopSession(false)">{{ text.stop }}</UiButton>
          <UiButton size="small" @click="closePanel">{{ text.collapse }}</UiButton>
        </div>
      </header>

      <div v-if="!active" class="desktop-control-consent">
        <UiAlert
          type="warning"
          :closable="false"
          show-icon
          :title="text.consentTitle"
          :description="text.consentDescription"
        />
        <div class="desktop-control-consent-actions">
          <UiButton @click="closePanel">{{ text.cancel }}</UiButton>
          <UiButton type="primary" :loading="busy" data-testid="desktop-control-start" @click="startSession">
            {{ text.start }}
          </UiButton>
        </div>
      </div>

      <template v-else>
        <div class="desktop-control-toolbar">
          <label class="desktop-control-switch">
            <span>{{ text.allowAi }}</span>
            <UiSwitch :model-value="agentEnabled" :loading="busy" :disabled="!aiSupported" @change="setAgent" />
          </label>
          <label class="desktop-control-switch">
            <span>{{ text.autoApprove }}</span>
            <UiSwitch v-model="autoApprove" :disabled="!agentEnabled" />
          </label>
          <span class="desktop-control-hint">{{ text.manualHint }}</span>
          <span v-if="!aiSupported" class="desktop-control-hint">{{ text.piHint }}</span>
        </div>

        <div v-if="capabilities && (!capabilities.contentProtected || !capabilities.inputPassthrough)" class="desktop-control-alert">
          <UiAlert
            type="warning"
            :closable="false"
            show-icon
            :title="!capabilities.inputPassthrough ? text.noPassthrough : text.noProtection"
          />
        </div>

        <div class="desktop-control-stage">
          <div
            ref="screenRef"
            class="desktop-control-screen"
            :style="screenStyle"
            tabindex="0"
            @click="onScreenClick"
            @dblclick.prevent="onScreenDoubleClick"
            @contextmenu.prevent="onScreenContextMenu"
            @wheel.prevent="onScreenWheel"
          >
            <video
              v-if="previewKind === 'live'"
              ref="videoRef"
              class="desktop-control-media"
              muted
              autoplay
              playsinline
            />
            <img
              v-else-if="previewKind === 'snapshot' && snapshot"
              class="desktop-control-media"
              :src="snapshot"
              alt="桌面当前截图"
            />
            <div v-else class="desktop-control-empty">
              <span>{{ text.loadingScreen }}</span>
            </div>
            <div
              v-if="cursor.visible"
              class="desktop-virtual-pointer"
              :class="{ 'is-tap': tapPulse }"
              :style="cursorStyle"
              aria-hidden="true"
            >
              <svg viewBox="12 20 102 80">
                <path d="M18 87 65 29q4-5 7 1l37 57-38-24z" />
              </svg>
            </div>
            <span class="desktop-control-pointer-hint">{{ text.pointerHint }}</span>
          </div>
        </div>

        <p v-if="previewNote" class="desktop-control-note" role="status">{{ previewNote }}</p>

        <div v-if="approval" class="desktop-control-approval" role="alertdialog" aria-modal="true">
          <div class="desktop-control-approval-card">
            <h3>{{ text.approvalTitle }}</h3>
            <p>{{ text.approvalDescription }}</p>
            <ol>
              <li v-for="(step, index) in approval.steps" :key="index">{{ describeStep(step) }}</li>
            </ol>
            <div class="desktop-control-approval-actions">
              <UiButton @click="control.reject()">{{ text.reject }}</UiButton>
              <UiButton type="primary" data-testid="desktop-control-approve" @click="control.approve()">{{ text.approve }}</UiButton>
            </div>
          </div>
        </div>
      </template>
    </section>
  </Teleport>
</template>

<style scoped>
.desktop-control-layer {
  position: fixed;
  inset: 0;
  z-index: 1990;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  background: color-mix(in srgb, var(--el-bg-color, #fff) 80%, #0f172a 20%);
  color: var(--el-text-color-primary, #172033);
  font: 13px/1.5 system-ui, sans-serif;
}
.desktop-control-header,
.desktop-control-toolbar {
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
.desktop-control-header { justify-content: space-between; }
.desktop-control-title,
.desktop-control-actions,
.desktop-control-switch {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}
.desktop-control-actions { flex: 0 0 auto; }
.desktop-control-toolbar { flex-wrap: wrap; }
.desktop-control-switch span { white-space: nowrap; }
.desktop-control-hint {
  flex: 1 1 260px;
  color: var(--el-text-color-secondary, #667085);
  font-size: 12px;
}
.desktop-control-alert { flex: 0 0 auto; }
.desktop-control-stage {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  align-items: center;
  justify-content: center;
}
.desktop-control-screen {
  --desktop-screen-ratio: 1.7777778;
  position: relative;
  height: min(100%, calc((100vw - 24px) / var(--desktop-screen-ratio)));
  max-width: 100%;
  overflow: hidden;
  border: 1px solid var(--el-border-color-dark, #b8c0cc);
  border-radius: 12px;
  outline: none;
  background: #10151d;
  box-shadow: 0 18px 52px #00000042;
  aspect-ratio: var(--desktop-screen-ratio);
}
.desktop-control-screen:focus-visible {
  box-shadow: 0 0 0 3px var(--el-color-primary-light-5, #9ac7ff), 0 18px 52px #00000042;
}
.desktop-control-media {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: fill;
  user-select: none;
}
.desktop-control-empty {
  display: grid;
  width: 100%;
  height: 100%;
  place-items: center;
  color: #dbe4ef;
}
.desktop-virtual-pointer {
  position: absolute;
  z-index: 3;
  width: 34px;
  height: 34px;
  margin: -2px 0 0 -16px;
  pointer-events: none;
  filter: drop-shadow(0 0 7px #2b7de955) drop-shadow(0 0 18px #2b7de94d);
  transition: left 100ms linear, top 100ms linear;
}
.desktop-virtual-pointer svg {
  width: 34px;
  overflow: visible;
  transform: rotate(-38deg);
  transform-origin: 50% 20%;
}
.desktop-virtual-pointer path {
  fill: color-mix(in srgb, var(--el-color-primary, #2b7de9) 82%, transparent);
  stroke: var(--el-bg-color-overlay, #fff);
  stroke-linejoin: round;
  stroke-width: 7;
}
.desktop-virtual-pointer.is-tap svg {
  animation: desktop-pointer-tap 160ms ease-out;
}
@keyframes desktop-pointer-tap {
  50% { transform: rotate(-38deg) scale(0.78); }
}
.desktop-control-pointer-hint {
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
.desktop-control-consent {
  display: grid;
  flex: 1 1 auto;
  max-width: 720px;
  margin: 10vh auto auto;
  gap: 18px;
}
.desktop-control-consent-actions,
.desktop-control-approval-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.desktop-control-note {
  position: absolute;
  left: 50%;
  top: 84px;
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
.desktop-control-approval {
  position: fixed;
  inset: 0;
  z-index: 4;
  display: grid;
  place-items: center;
  padding: 24px;
  background: #0f172a66;
}
.desktop-control-approval-card {
  width: min(520px, calc(100vw - 32px));
  max-height: 70vh;
  overflow: auto;
  padding: 18px 20px;
  border: 1px solid var(--el-border-color, #d5dbe5);
  border-radius: 12px;
  background: var(--el-bg-color-overlay, #fff);
  box-shadow: 0 24px 64px #00000052;
}
.desktop-control-approval-card h3 { margin: 0 0 8px; font-size: 16px; }
.desktop-control-approval-card ol { margin: 10px 0 18px; padding-left: 22px; }
.desktop-control-approval-card li { margin: 4px 0; overflow-wrap: anywhere; }
@media (prefers-reduced-motion: reduce) {
  .desktop-virtual-pointer { transition: none; }
  .desktop-virtual-pointer.is-tap svg { animation: none; }
}

</style>
