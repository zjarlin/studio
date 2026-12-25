<script setup lang="ts">
import { computed, nextTick, ref, unref, useAttrs, useSlots, watch } from 'vue'
import Icon from '@zjarlin/ui-icon/Icon.vue'
import UiDialog from '../ui-dialog/UiDialog.vue'

defineOptions({ name: 'Dialog', inheritAttrs: false })

const attrs = useAttrs()
const slots = useSlots()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  open: []
  opened: []
  close: []
  closed: []
}>()

const props = withDefaults(
  defineProps<{
    modelValue?: boolean
    title?: string
    fullscreen?: boolean
    width?: string | number
    closeOnClickModal?: boolean
    /** 是否开启滚动条。如果是的话，按照 maxHeight 设置最大高度 */
    scroll?: boolean
    maxHeight?: string | number
  }>(),
  {
    modelValue: false,
    title: 'Dialog',
    fullscreen: true,
    width: '40%',
    closeOnClickModal: false,
    scroll: false,
    maxHeight: '400px',
  },
)

const isNumber = (value: unknown): value is number => typeof value === 'number'
const isFullscreen = ref(false)
const closing = ref(false)
const dialogHeight = ref(isNumber(props.maxHeight) ? `${props.maxHeight}px` : props.maxHeight)

const toggleFull = () => {
  isFullscreen.value = !unref(isFullscreen)
}

watch(
  () => isFullscreen.value,
  async (value: boolean) => {
    await nextTick()
    if (value) {
      const windowHeight = document.documentElement.offsetHeight
      dialogHeight.value = `${windowHeight - 55 - 60 - (slots.footer ? 63 : 0)}px`
      return
    }
    dialogHeight.value = isNumber(props.maxHeight) ? `${props.maxHeight}px` : props.maxHeight
  },
  { immediate: true },
)

const dialogStyle = computed(() => ({ height: unref(dialogHeight) }))

function closeHandler() {
  closing.value = true
  emit('close')
}

function closedHandler() {
  closing.value = false
  emit('closed')
}
</script>

<template>
  <UiDialog
    v-bind="attrs"
    :model-value="props.modelValue"
    :fullscreen="isFullscreen"
    :width="props.width"
    :close-on-click-modal="props.closeOnClickModal"
    destroy-on-close
    draggable
    align-center
    lock-scroll
    class="com-dialog"
    header-class="h-[54px] !p-0 !mr-0 border-b border-solid border-[var(--el-border-color)]"
    body-class="!p-[15px]"
    footer-class="border-t border-solid border-[var(--el-border-color)]"
    :show-close="false"
    @update:model-value="emit('update:modelValue', $event)"
    @open="emit('open')"
    @opened="emit('opened')"
    @close="closeHandler"
    @closed="closedHandler"
  >
    <template #header="{ close }">
      <div class="com-dialog__header-inner relative flex h-[54px] items-center justify-between pl-[15px] pr-[15px]">
        <slot name="title">
          {{ title }}
        </slot>
        <div class="com-dialog__actions absolute right-[15px] top-1/2 flex h-[54px] -translate-y-1/2 items-center justify-between">
          <Icon
            v-if="fullscreen"
            class="com-dialog__action com-dialog__action--gap mr-[10px] cursor-pointer hover:text-primary"
            :icon="isFullscreen ? 'radix-icons:exit-full-screen' : 'radix-icons:enter-full-screen'"
            color="var(--el-color-info)"
            @click="toggleFull"
          />
          <Icon
            class="com-dialog__action cursor-pointer hover:text-primary"
            icon="ep:close"
            color="var(--el-color-info)"
            @click.stop="close"
          />
        </div>
      </div>
    </template>

    <div v-if="scroll" class="overflow-y-auto" :style="dialogStyle">
      <slot />
    </div>
    <slot v-else />
    <template v-if="slots.footer" #footer>
      <div :style="{ 'pointer-events': closing ? 'none' : 'auto' }">
        <slot name="footer" />
      </div>
    </template>
  </UiDialog>
</template>
