<script setup lang="ts">
import { computed, type Component } from 'vue'
import { BuiIconBase } from '../icons'

const props = withDefaults(defineProps<{
  type?: '' | 'primary' | 'success' | 'warning' | 'danger' | 'info'
  size?: 'small' | 'default' | 'large'
  text?: boolean
  link?: boolean
  plain?: boolean
  round?: boolean
  circle?: boolean
  loading?: boolean
  disabled?: boolean
  icon?: Component | string
  nativeType?: 'button' | 'submit' | 'reset'
}>(), {
  type: '', size: 'default', text: false, link: false, plain: false, round: false,
  circle: false, loading: false, disabled: false, nativeType: 'button'
})

const emit = defineEmits<{ click: [event: MouseEvent] }>()

const classes = computed(() => [
  'bui-button',
  props.type ? `is-${props.type}` : '',
  props.size !== 'default' ? `is-${props.size}` : '',
  {
    'is-text': props.text,
    'is-link': props.link,
    'is-plain': props.plain,
    'is-round': props.round,
    'is-circle': props.circle,
    'is-loading': props.loading
  }
])
</script>

<template>
  <button :type="nativeType" :class="classes" :disabled="disabled || loading" @click="emit('click', $event)">
    <BuiIconBase v-if="loading" name="loading" :size="13" />
    <BuiIconBase v-else-if="typeof icon === 'string'" :name="icon" class="bui-button__icon" :size="13" />
    <component :is="icon" v-else-if="icon" class="bui-button__icon" :size="13" />
    <slot />
  </button>
</template>
