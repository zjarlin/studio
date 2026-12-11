<script setup lang="ts">
import { computed, nextTick, ref, unref, useAttrs, useSlots, watch } from 'vue'
import { ElDialog, ElScrollbar } from 'element-plus'
import { Icon } from '@zjarlin/ui-icon/icon'

defineOptions({ name: 'Dialog' })

const slots = useSlots()
const attrs = useAttrs()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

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
    maxHeight: '400px'
  }
)

const isNumber = (value: unknown): value is number => typeof value === 'number'

const getBindValue = computed(() => {
  const delArr: string[] = ['fullscreen', 'title', 'maxHeight', 'appendToBody', 'closeOnClickModal']
  const obj: Record<string, any> = { ...attrs, ...props }
  for (const key in obj) {
    if (delArr.indexOf(key) !== -1) {
      delete obj[key]
    }
  }
  return obj
})

const isFullscreen = ref(false)

const toggleFull = () => {
  isFullscreen.value = !unref(isFullscreen)
}

const dialogHeight = ref(isNumber(props.maxHeight) ? `${props.maxHeight}px` : props.maxHeight)

watch(
  () => isFullscreen.value,
  async (val: boolean) => {
    await nextTick()
    if (val) {
      const windowHeight = document.documentElement.offsetHeight
      dialogHeight.value = `${windowHeight - 55 - 60 - (slots.footer ? 63 : 0)}px`
    } else {
      dialogHeight.value = isNumber(props.maxHeight) ? `${props.maxHeight}px` : props.maxHeight
    }
  },
  { immediate: true }
)

const dialogStyle = computed(() => ({ height: unref(dialogHeight) }))

const closing = ref(false)

function closeHandler() {
  emit('update:modelValue', false)
  closing.value = true
}

function closedHandler() {
  closing.value = false
}
</script>

<template>
  <ElDialog
    v-bind="getBindValue"
    :close-on-click-modal="closeOnClickModal"
    :fullscreen="isFullscreen"
    :width="width"
    destroy-on-close
    draggable
    class="com-dialog"
    :show-close="false"
    lock-scroll
    @close="closeHandler"
    @closed="closedHandler"
  >
    <template #header="{ close }">
      <div class="com-dialog__header-inner">
        <slot name="title">
          {{ title }}
        </slot>
        <div class="com-dialog__actions">
          <Icon
            v-if="fullscreen"
            class="com-dialog__action com-dialog__action--gap"
            :icon="isFullscreen ? 'radix-icons:exit-full-screen' : 'radix-icons:enter-full-screen'"
            color="var(--el-color-info)"
            @click="toggleFull"
          />
          <Icon
            class="com-dialog__action"
            icon="ep:close"
            color="var(--el-color-info)"
            @click.stop="close"
          />
        </div>
      </div>
    </template>

    <ElScrollbar v-if="scroll" :style="dialogStyle">
      <slot></slot>
    </ElScrollbar>
    <slot v-else></slot>
    <template v-if="slots.footer" #footer>
      <div :style="{ 'pointer-events': closing ? 'none' : 'auto' }">
        <slot name="footer"></slot>
      </div>
    </template>
  </ElDialog>
</template>

<style>
.com-dialog .el-overlay-dialog {
  display: flex;
  justify-content: center;
  align-items: center;
}

.com-dialog .el-dialog {
  margin: 0 !important;
}

.com-dialog .el-dialog__header {
  height: 54px;
  padding: 0;
  margin-right: 0 !important;
  border-bottom: 1px solid var(--el-border-color);
}

.com-dialog .el-dialog__body {
  padding: 15px !important;
}

.com-dialog .el-dialog__footer {
  border-top: 1px solid var(--el-border-color);
}

.com-dialog .el-dialog__headerbtn {
  top: 0;
}

.com-dialog__header-inner {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 54px;
  padding-left: 15px;
  padding-right: 15px;
}

.com-dialog__actions {
  position: absolute;
  top: 50%;
  right: 15px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 54px;
  transform: translateY(-50%);
}

.com-dialog__action {
  cursor: pointer;
}

.com-dialog__action--gap {
  margin-right: 10px;
}

.com-dialog__action:hover {
  color: var(--el-color-primary);
}
</style>
