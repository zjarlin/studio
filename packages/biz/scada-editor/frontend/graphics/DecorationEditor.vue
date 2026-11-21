<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { DrawingDecoration } from '@scada-kernel/graphics/decoration.d.mts'
import { DECORATION_LIMITS } from '@scada-kernel/graphics/decoration.mjs'
import { DECORATION_DEFAULTS, toggleDecorationSection } from '@scada-kernel/graphics/selection-edit.mjs'
import { graphicsMessages } from './messages'

// 装饰编辑器：三段（背景/边框/阴影）+ 整体透明度 + 装饰总开关。
// 只描述配置形状，几何换算交给 decoration.mjs，画布与导出共用同一份求值。
const props = defineProps<{
  decoration?: DrawingDecoration
  editing: boolean
}>()

const emit = defineEmits<{
  update: [decoration: DrawingDecoration | undefined]
}>()

const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })

// 装饰段取值就地内联：它依赖这一行常量，属于组件私有派生类型，不值得单开一份类型文件。
const sections = ['background', 'border', 'shadow'] as const

const current = computed(() => props.decoration)
const enabled = computed(() => current.value?.enabled !== false)

function commit(next: DrawingDecoration | undefined) {
  if (!props.editing) return
  emit('update', next)
}

/** 开关一段：开就落默认值，关就删掉该段（与工具条共用同一份默认值）。 */
function toggle(section: (typeof sections)[number], on: boolean) {
  commit(toggleDecorationSection(current.value, section, on))
}

function patchSection(section: (typeof sections)[number], patch: Record<string, unknown>) {
  const base = current.value?.[section] ?? DECORATION_DEFAULTS[section]
  commit({ ...(current.value ?? {}), [section]: { ...base, ...patch } })
}

function number(section: (typeof sections)[number], key: string, event: Event) {
  const input = event.target as HTMLInputElement
  const [min, max] = DECORATION_LIMITS[key] ?? [-1e9, 1e9]
  const value = Number(input.value)
  const next = Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : 0
  // 输入框显示被钳制后的值，避免界面留着一个保存时会被拒绝的数字。
  input.value = String(next)
  patchSection(section, { [key]: next })
}

function color(section: (typeof sections)[number], key: string, event: Event) {
  const value = (event.target as HTMLInputElement).value.trim()
  if (!/^(none|#[0-9a-fA-F]{6})$/.test(value)) return
  patchSection(section, { [key]: value })
}

function opacity(event: Event) {
  const input = event.target as HTMLInputElement
  const [min, max] = DECORATION_LIMITS.opacity
  const value = Number(input.value)
  const next = Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : 1
  input.value = String(next)
  commit({ ...(current.value ?? {}), opacity: next })
}

function toggleEnabled(on: boolean) {
  // 总开关只改 enabled，不销毁已配好的三段，重新打开时原样恢复。
  commit({ ...(current.value ?? {}), enabled: on })
}
</script>

<template>
  <section class="decoration-editor">
    <p class="decoration-hint">{{ t('shapes.decorationHint') }}</p>
    <label class="decoration-toggle is-strong">
      <input
        type="checkbox"
        :checked="enabled"
        :disabled="!editing"
        @change="toggleEnabled(($event.target as HTMLInputElement).checked)"
      />
      {{ t('shapes.decorationEnabled') }}
    </label>
    <label class="decoration-field">
      {{ t('shapes.opacity') }}
      <input
        type="number"
        min="0.2"
        max="1"
        step="0.05"
        :value="current?.opacity ?? 1"
        :disabled="!editing || !enabled"
        @change="opacity"
      />
    </label>

    <fieldset v-for="section in sections" :key="section" class="decoration-section">
      <legend>
        <label class="decoration-toggle">
          <input
            type="checkbox"
            :checked="Boolean(current?.[section])"
            :disabled="!editing || !enabled"
            @change="toggle(section, ($event.target as HTMLInputElement).checked)"
          />
          {{ t('shapes.' + section) }}
        </label>
      </legend>
      <template v-if="current?.[section]">
        <template v-if="section === 'background'">
          <label class="decoration-field">
            {{ t('shapes.backgroundColor') }}
            <input
              :value="current.background?.color ?? 'none'"
              :disabled="!editing"
              placeholder="#0b1a29 / none"
              @change="color('background', 'color', $event)"
            />
          </label>
          <label class="decoration-field">
            {{ t('shapes.backgroundRadius') }}
            <input
              type="number"
              min="0"
              max="64"
              :value="current.background?.radius ?? 8"
              :disabled="!editing"
              @change="number('background', 'radius', $event)"
            />
          </label>
          <label class="decoration-field">
            {{ t('shapes.backgroundPadding') }}
            <input
              type="number"
              min="0"
              max="32"
              :value="current.background?.padding ?? 6"
              :disabled="!editing"
              @change="number('background', 'padding', $event)"
            />
          </label>
        </template>
        <template v-else-if="section === 'border'">
          <label class="decoration-field">
            {{ t('shapes.borderColor') }}
            <input
              :value="current.border?.color ?? '#38bdf8'"
              :disabled="!editing"
              placeholder="#38bdf8"
              @change="color('border', 'color', $event)"
            />
          </label>
          <label class="decoration-field">
            {{ t('shapes.borderWidth') }}
            <input
              type="number"
              min="0"
              max="16"
              :value="current.border?.width ?? 2"
              :disabled="!editing"
              @change="number('border', 'width', $event)"
            />
          </label>
          <label class="decoration-field">
            {{ t('shapes.backgroundRadius') }}
            <input
              type="number"
              min="0"
              max="64"
              :value="current.border?.radius ?? 8"
              :disabled="!editing"
              @change="number('border', 'radius', $event)"
            />
          </label>
          <label class="decoration-field">
            {{ t('shapes.borderDash') }}
            <input
              type="number"
              min="0"
              max="32"
              :value="current.border?.dash ?? 0"
              :disabled="!editing"
              @change="number('border', 'dash', $event)"
            />
          </label>
        </template>
        <template v-else>
          <label class="decoration-field">
            {{ t('shapes.shadowColor') }}
            <input
              :value="current.shadow?.color ?? '#000000'"
              :disabled="!editing"
              placeholder="#000000"
              @change="color('shadow', 'color', $event)"
            />
          </label>
          <label class="decoration-field">
            {{ t('shapes.shadowBlur') }}
            <input
              type="number"
              min="0"
              max="64"
              :value="current.shadow?.blur ?? 12"
              :disabled="!editing"
              @change="number('shadow', 'blur', $event)"
            />
          </label>
          <label class="decoration-field">
            {{ t('shapes.shadowOffsetX') }}
            <input
              type="number"
              min="-64"
              max="64"
              :value="current.shadow?.x ?? 0"
              :disabled="!editing"
              @change="number('shadow', 'x', $event)"
            />
          </label>
          <label class="decoration-field">
            {{ t('shapes.shadowOffsetY') }}
            <input
              type="number"
              min="-64"
              max="64"
              :value="current.shadow?.y ?? 4"
              :disabled="!editing"
              @change="number('shadow', 'y', $event)"
            />
          </label>
          <label class="decoration-field">
            {{ t('shapes.shadowAlpha') }}
            <input
              type="number"
              min="0"
              max="1"
              step="0.05"
              :value="current.shadow?.alpha ?? 0.35"
              :disabled="!editing"
              @change="number('shadow', 'alpha', $event)"
            />
          </label>
        </template>
        <!-- 这里删的是装饰段，不是图元：不能复用「删除对象」的文案。 -->
        <button type="button" class="decoration-remove" :disabled="!editing" @click="toggle(section, false)">
          {{ t('shapes.removeDecoration') }}
        </button>
      </template>
    </fieldset>
  </section>
</template>

<style scoped>
.decoration-editor {
  display: grid;
  gap: 10px;
}
.decoration-hint {
  margin: 0;
  color: var(--scada-text-dim);
  font-size: 12px;
}
.decoration-toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}
.decoration-toggle.is-strong {
  color: var(--scada-text-strong);
  font-weight: 600;
}
.decoration-field {
  display: grid;
  gap: 4px;
  font-size: 12px;
}
.decoration-section {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 8px;
  border: 1px solid var(--scada-track);
  border-radius: 6px;
}
.decoration-section legend {
  padding: 0 4px;
}
.decoration-remove {
  justify-self: start;
}
</style>
