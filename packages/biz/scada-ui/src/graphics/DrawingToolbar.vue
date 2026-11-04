<script setup lang="ts">
import type { Component } from "vue";
import { useI18n } from "vue-i18n";
import { SHAPE_KINDS, type DrawingScene, type ShapeKind } from "./scene.mjs";
import { graphicsMessages } from "./messages";

defineProps<{
  managed: boolean;
  editing: boolean;
  canUndo: boolean;
  canRedo: boolean;
  connecting: boolean;
  canCopy: boolean;
  canRemove: boolean;
  scene: DrawingScene;
  contributions: Component[];
}>();

const emit = defineEmits<{
  edit: [];
  preview: [];
  undo: [];
  redo: [];
  connect: [];
  duplicate: [];
  remove: [];
  fit: [];
  zoomIn: [];
  zoomOut: [];
  commands: [];
  addShape: [kind: ShapeKind];
}>();

const { t } = useI18n({ useScope: "local", messages: graphicsMessages });
</script>

<template>
  <div class="drawing-toolbar">
    <component
      v-for="(component, index) in contributions"
      :key="index"
      :is="component"
      :scene="scene"
      :editing="editing"
    />
    <div v-if="!managed" class="tool-group">
      <button type="button" :class="{ active: editing }" @click="emit('edit')">
        {{ t("edit") }}
      </button>
      <button
        type="button"
        :class="{ active: !editing }"
        @click="emit('preview')"
      >
        {{ t("preview") }}
      </button>
    </div>
    <div class="tool-group">
      <button
        type="button"
        :class="{ active: connecting }"
        :aria-pressed="connecting"
        :disabled="!editing"
        :title="t('connectHint')"
        @click="emit('connect')"
      >
        {{ t(connecting ? "connecting" : "connect") }}
      </button>
      <button
        type="button"
        :disabled="!canCopy || !editing"
        @click="emit('duplicate')"
      >
        {{ t("copy") }}
      </button>
      <button
        type="button"
        class="danger"
        :disabled="!canRemove || !editing"
        @click="emit('remove')"
      >
        {{ t("remove") }}
      </button>
    </div>
    <div class="tool-group">
      <button
        type="button"
        :disabled="!canUndo || !editing"
        :title="t('undo')"
        :aria-label="t('undo')"
        @click="emit('undo')"
      >
        {{ t("undo") }}
      </button>
      <button
        type="button"
        :disabled="!canRedo || !editing"
        :title="t('redo')"
        :aria-label="t('redo')"
        @click="emit('redo')"
      >
        {{ t("redo") }}
      </button>
    </div>
    <div class="tool-group">
      <button type="button" @click="emit('fit')">{{ t("fit") }}</button>
      <button type="button" @click="emit('zoomOut')">{{ t("zoomOut") }}</button>
      <button type="button" @click="emit('zoomIn')">{{ t("zoomIn") }}</button>
      <button type="button" :disabled="!editing" @click="emit('commands')">
        {{ t("commands") }}
      </button>
    </div>
    <div class="tool-group" :aria-label="t('shapes.title')">
      <button
        v-for="kind in SHAPE_KINDS"
        :key="kind"
        type="button"
        :disabled="!editing"
        :draggable="editing"
        @dragstart="
          $event.dataTransfer?.setData('application/x-scada-shape', kind)
        "
        @click="emit('addShape', kind)"
      >
        {{ t("shapes." + kind) }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.drawing-toolbar,
.drawing-toolbar * {
  box-sizing: border-box;
}
.drawing-toolbar {
  min-height: 36px;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 3px 6px;
  border-bottom: 1px solid var(--edge);
  background: var(--scada-bg-toolbar);
  flex-wrap: wrap;
}
.drawing-toolbar button {
  border: 1px solid var(--scada-edge-soft);
  border-radius: 5px;
  background: var(--scada-button-bg);
  color: var(--scada-button-text);
  padding: 7px 10px;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transition:
    background 0.15s,
    border-color 0.15s;
  white-space: nowrap;
}
.drawing-toolbar button:hover:not(:disabled) {
  background: var(--scada-button-hover);
  border-color: var(--scada-accent-border-strong);
  color: var(--scada-text);
}
.drawing-toolbar button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.drawing-toolbar button:disabled {
  opacity: 0.38;
  cursor: not-allowed;
}
.tool-group {
  display: flex;
  flex-wrap: wrap;
  min-width: 0;
  gap: 4px;
  padding-right: 8px;
  border-right: 1px solid var(--scada-edge);
}
.tool-group:last-child {
  border: 0;
  padding: 0;
}
.tool-group button {
  padding: 5px 7px;
  border-color: transparent;
  background: transparent;
}
.tool-group button.active {
  background: var(--scada-bg-active);
}
.drawing-toolbar button.danger {
  color: var(--scada-danger);
}
</style>
