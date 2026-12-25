<script lang="ts" setup>
import { UiButton } from '@zjarlin/ui-overlay'
import { computed } from 'vue'
import pageError from '../assets/svgs/404.svg'
import networkError from '../assets/svgs/500.svg'
import noPermission from '../assets/svgs/403.svg'
import { propTypes } from '@zjarlin/ui-foundation/vue/propTypes'
import { useI18n } from '@zjarlin/i18n/host'
import type { ErrorMap, ErrorType } from './types'

defineOptions({ name: 'Error' })

const { t } = useI18n()

const errorMap: Record<ErrorType, ErrorMap> = {
  '404': {
    url: pageError,
    message: t('error.pageError'),
    buttonText: t('error.returnToHome')
  },
  '500': {
    url: networkError,
    message: t('error.networkError'),
    buttonText: t('error.returnToHome')
  },
  '403': {
    url: noPermission,
    message: t('error.noPermission'),
    buttonText: t('error.returnToHome')
  }
}

const props = defineProps({
  type: propTypes.string.validate((v: string) => ['404', '500', '403'].includes(v)).def('404')
})

const currentError = computed(() => errorMap[props.type as ErrorType])

const emit = defineEmits(['errorClick'])

const btnClick = () => {
  emit('errorClick', props.type)
}
</script>

<template>
  <div class="flex justify-center">
    <div class="text-center">
      <img :src="currentError.url" alt="" width="350" />
      <div class="text-14px text-info">{{ currentError.message }}</div>
      <div class="mt-20px">
        <UiButton type="primary" @click="btnClick">{{ currentError.buttonText }}</UiButton>
      </div>
    </div>
  </div>
</template>
