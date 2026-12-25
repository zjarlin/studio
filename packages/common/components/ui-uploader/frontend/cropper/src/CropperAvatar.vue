<template>
  <div class="user-info-head relative inline-block" @click="open()">
    <UiAvatar v-if="sourceValue" :src="sourceValue" alt="avatar" class="img-circle img-lg rounded-full w-[120px] h-[120px]" />
    <UiAvatar v-if="!sourceValue" :src="avatar" alt="avatar" class="img-circle img-lg rounded-full w-[120px] h-[120px]" />
    <UiButton v-if="showBtn" :class="`${prefixCls}-upload-btn`" class="my-[10px] mx-auto" @click="open()">
      {{ btnText ? btnText : t('cropper.selectImage') }}
    </UiButton>
    <CopperModal
      ref="cropperModelRef"
      :src-value="sourceValue"
      @upload-success="handleUploadSuccess"
    />
  </div>
</template>
<script lang="ts" setup>
import { UiAvatar, UiButton } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { ref, watch, watchEffect } from 'vue'
import { useI18n } from '@zjarlin/i18n/host'
import { propTypes } from '@zjarlin/ui-foundation/vue/propTypes'
import CopperModal from './CopperModal.vue'
import avatar from '../../assets/imgs/avatar.gif'
defineOptions({ name: 'CropperAvatar' })
const props = defineProps({
  width: propTypes.string.def('200px'),
  value: propTypes.string.def(''),
  showBtn: propTypes.bool.def(true),
  btnText: propTypes.string.def('')
})
const emit = defineEmits(['update:value', 'change'])
const sourceValue = ref(props.value)
const prefixCls = 'ui-cropper-avatar'
const message = useMessage()
const { t } = useI18n()
const cropperModelRef = ref()
watchEffect(() => {
  sourceValue.value = props.value
})
watch(
  () => sourceValue.value,
  (v: string) => {
    emit('update:value', v)
  }
)
function handleUploadSuccess({ source, data, filename }: { source: string; data: Blob; filename: string }) {
  sourceValue.value = source
  emit('change', { source, data, filename })
  message.success(t('cropper.uploadSuccess'))
}
function open() {
  cropperModelRef.value.openModal()
}
function close() {
  cropperModelRef.value.closeModal()
}
defineExpose({
  open,
  close
})
</script>
<style lang="scss" scoped>
.user-info-head:hover::after {
  position: absolute;
  inset: 0;
  font-size: 24px;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  font-style: normal;
  line-height: 110px;
  color: #eee;
  cursor: pointer;
  background: rgb(0 0 0 / 50%);
  border-radius: 50%;
  content: '+';
}
</style>
