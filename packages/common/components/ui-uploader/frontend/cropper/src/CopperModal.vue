<template>
  <div @click.stop>
    <Dialog
      v-model="dialogVisible"
      :can-fullscreen="false"
      :title="t('cropper.modalTitle')"
      max-height="380px"
      width="800px"
    >
      <div :class="prefixCls" class="flex">
        <div :class="`${prefixCls}-left`" class="h-[340px] w-[55%]">
          <div :class="`${prefixCls}-cropper`" class="h-[300px]">
            <CropperImage
              v-if="src"
              :circled="circled"
              :src="src"
              height="300px"
              @cropend="handleCropend"
              @ready="handleReady"
            />
          </div>

          <div :class="`${prefixCls}-toolbar`" class="flex justify-between items-center mt-[10px]">
            <UiUpload :before-upload="handleBeforeUpload" :file-list="[]" accept="image/*">
              <UiTooltip :content="t('cropper.selectImage')" placement="bottom">
                <XButton pre-icon="ant-design:upload-outlined" type="primary" />
              </UiTooltip>
            </UiUpload>
            <UiSpace>
              <UiTooltip :content="t('cropper.btn_reset')" placement="bottom">
                <XButton
                  :disabled="!src"
                  pre-icon="ant-design:reload-outlined"
                  size="small"
                  type="primary"
                  @click="handlerToolbar('reset')"
                />
              </UiTooltip>
              <UiTooltip :content="t('cropper.btn_rotate_left')" placement="bottom">
                <XButton
                  :disabled="!src"
                  pre-icon="ant-design:rotate-left-outlined"
                  size="small"
                  type="primary"
                  @click="handlerToolbar('rotate', -45)"
                />
              </UiTooltip>
              <UiTooltip :content="t('cropper.btn_rotate_right')" placement="bottom">
                <XButton
                  :disabled="!src"
                  pre-icon="ant-design:rotate-right-outlined"
                  size="small"
                  type="primary"
                  @click="handlerToolbar('rotate', 45)"
                />
              </UiTooltip>
              <UiTooltip :content="t('cropper.btn_scale_x')" placement="bottom">
                <XButton
                  :disabled="!src"
                  pre-icon="vaadin:arrows-long-h"
                  size="small"
                  type="primary"
                  @click="handlerToolbar('scaleX')"
                />
              </UiTooltip>
              <UiTooltip :content="t('cropper.btn_scale_y')" placement="bottom">
                <XButton
                  :disabled="!src"
                  pre-icon="vaadin:arrows-long-v"
                  size="small"
                  type="primary"
                  @click="handlerToolbar('scaleY')"
                />
              </UiTooltip>
              <UiTooltip :content="t('cropper.btn_zoom_in')" placement="bottom">
                <XButton
                  :disabled="!src"
                  pre-icon="ant-design:zoom-in-outlined"
                  size="small"
                  type="primary"
                  @click="handlerToolbar('zoom', 0.1)"
                />
              </UiTooltip>
              <UiTooltip :content="t('cropper.btn_zoom_out')" placement="bottom">
                <XButton
                  :disabled="!src"
                  pre-icon="ant-design:zoom-out-outlined"
                  size="small"
                  type="primary"
                  @click="handlerToolbar('zoom', -0.1)"
                />
              </UiTooltip>
            </UiSpace>
          </div>
        </div>
        <div :class="`${prefixCls}-right`" class="h-[340px] w-[45%]">
          <div :class="`${prefixCls}-preview`" class="w-[220px] h-[220px] mx-auto overflow-hidden border border-solid rounded-full">
            <img v-if="previewSource" :alt="t('cropper.preview')" :src="previewSource" class="w-full h-full" />
          </div>
          <template v-if="previewSource">
            <div :class="`${prefixCls}-group`" class="flex items-center justify-around pt-[8px] mt-[8px] border-t border-solid">
              <UiAvatar :src="previewSource" size="large" />
              <UiAvatar :size="48" :src="previewSource" />
              <UiAvatar :size="64" :src="previewSource" />
              <UiAvatar :size="80" :src="previewSource" />
            </div>
          </template>
        </div>
      </div>
      <template #footer>
        <UiButton type="primary" @click="handleOk">{{ t('cropper.okText') }}</UiButton>
      </template>
    </Dialog>
  </div>
</template>
<script lang="ts" setup>
import { UiUpload, UiTooltip, UiAvatar, UiButton, UiSpace } from '@zjarlin/ui-overlay'
import { ref } from 'vue'
import { useI18n } from '@zjarlin/i18n/host'
import { dataURLtoBlob } from '@zjarlin/ui-foundation/value/blob'
import { propTypes } from '@zjarlin/ui-foundation/vue/propTypes'
import Dialog from '@zjarlin/ui-overlay/dialog'
import { XButton } from '@zjarlin/ui-overlay/x-button'
import CropperImage from './Cropper.vue'
import type { CropendResult, Cropper } from './types'

defineOptions({ name: 'CopperModal' })

const props = defineProps({
  srcValue: propTypes.string.def(''),
  circled: propTypes.bool.def(true)
})
const emit = defineEmits(['uploadSuccess'])
const { t } = useI18n()
const prefixCls = 'ui-cropper-am'

const src = ref(props.srcValue)
const previewSource = ref('')
const cropper = ref<Cropper>()
const dialogVisible = ref(false)
let filename = ''
let scaleX = 1
let scaleY = 1

// 阻止上传
function handleBeforeUpload(file: File) {
  const reader = new FileReader()
  reader.readAsDataURL(file)
  src.value = ''
  previewSource.value = ''
  reader.onload = function (e) {
    src.value = (e.target?.result as string) ?? ''
    filename = file.name
  }
  return false
}

function handleCropend({ imgBase64 }: CropendResult) {
  previewSource.value = imgBase64
}

function handleReady(cropperInstance: Cropper) {
  cropper.value = cropperInstance
}

function handlerToolbar(event: 'reset' | 'rotate' | 'scaleX' | 'scaleY' | 'zoom', arg?: number) {
  if (!cropper.value) return
  switch (event) {
    case 'reset':
      cropper.value.reset()
      return
    case 'rotate':
    case 'zoom':
      cropper.value[event](arg ?? 0)
      return
    case 'scaleX':
    case 'scaleY':
      // 组件的 `scaleX()` / `scaleY()` 每次调用都取反；这里记账只用于按钮态。
      if (event === 'scaleX') scaleX = scaleX === -1 ? 1 : -1
      if (event === 'scaleY') scaleY = scaleY === -1 ? 1 : -1
      cropper.value[event]()
  }
}

async function handleOk() {
  const blob = dataURLtoBlob(previewSource.value)
  emit('uploadSuccess', { source: previewSource.value, data: blob, filename: filename })
}

function openModal() {
  dialogVisible.value = true
}

function closeModal() {
  dialogVisible.value = false
}

defineExpose({ openModal, closeModal })
</script>
<style>
.ui-cropper-am-cropper {
  background:
    linear-gradient(45deg, rgb(0 0 0 / 25%) 25%, transparent 0, transparent 75%, rgb(0 0 0 / 25%) 0)
      0 0 / 24px 24px,
    linear-gradient(45deg, rgb(0 0 0 / 25%) 25%, transparent 0, transparent 75%, rgb(0 0 0 / 25%) 0)
      12px 12px / 24px 24px,
    #eee;
}
</style>
