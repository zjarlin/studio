<script setup lang="ts">
import UiButton from '../ui-button/UiButton.vue'
import UiDrawer from '../ui-drawer/UiDrawer.vue'

defineOptions({ name: 'Drawer', inheritAttrs: false })

const props = withDefaults(defineProps<{
  modelValue?: boolean
  title?: string
  size?: string | number
  closeOnClickModal?: boolean
  direction?: 'ltr' | 'rtl' | 'ttb' | 'btt'
  isHeader?: boolean
}>(), {
  modelValue: false,
  title: '默认标题',
  size: '25%',
  closeOnClickModal: true,
  direction: 'rtl',
  isHeader: true,
})

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  close: []
  confirm: []
  cancel: []
}>()

function setVisible(visible: boolean) {
  emit('update:modelValue', visible)
}

function close() {
  setVisible(false)
  emit('close')
}

function confirm() {
  emit('confirm')
  close()
}

function cancel() {
  emit('cancel')
  close()
}
</script>

<template>
  <UiDrawer
    v-bind="$attrs"
    :model-value="props.modelValue"
    :title="props.title"
    :direction="props.direction"
    :with-header="props.isHeader"
    :size="props.size"
    :close-on-click-modal="props.closeOnClickModal"
    :show-close="false"
    @update:model-value="setVisible"
    @close="emit('close')"
  >
    <template #header="{ close: closeDrawer }">
      <h4>{{ props.title }}</h4>
      <UiButton circle link aria-label="关闭" @click="closeDrawer">×</UiButton>
    </template>

    <slot />

    <template #footer>
      <slot name="footer">
        <UiButton @click="cancel">取消</UiButton>
        <UiButton type="primary" @click="confirm">确定</UiButton>
      </slot>
    </template>
  </UiDrawer>
</template>
