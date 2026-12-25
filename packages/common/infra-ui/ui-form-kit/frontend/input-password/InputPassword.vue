<script setup lang="ts">
import { UiInput } from '@zjarlin/ui-overlay'
import { computed, ref, unref, watch } from 'vue'
import type { ZxcvbnResult } from '@zxcvbn-ts/core'
import { ZxcvbnFactory } from '@zxcvbn-ts/core'
import { Icon } from '@zjarlin/ui-icon/icon'
import { getPrefixCls } from '@zjarlin/ui-foundation/style/design'

defineOptions({ name: 'InputPassword' })

const prefixCls = getPrefixCls('input-password')

const props = withDefaults(defineProps<{ strength?: boolean; modelValue?: string }>(), {
  strength: false,
  modelValue: ''
})

watch(
  () => props.modelValue,
  (val: string) => {
    if (val === unref(valueRef)) return
    valueRef.value = val
  }
)

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

// 设置input的type属性
const textType = ref<'password' | 'text'>('password')

const changeTextType = () => {
  textType.value = unref(textType) === 'text' ? 'password' : 'text'
}

// 输入框的值
const valueRef = ref(props.modelValue)

watch(
  () => valueRef.value,
  (val: string) => {
    emit('update:modelValue', val)
  }
)

// 获取密码强度
//
// `@zxcvbn-ts/core` 4.x 取消了模块级的 `zxcvbn()` 函数，改成实例 API
// （`new ZxcvbnFactory(options)` + `.check()`）。本仓从未安装语言词典包
// （`@zxcvbn-ts/language-*`），所以 v4 的默认选项与 v3 的默认单例等价 ——
// 实测 `abc`/`qwerty`/`password123`/`iloveyou` 等输入两版 `score` 与 `guesses` 完全相同。
// 实例在模块级建一次：每次输入都 new 一遍会把 trie 索引重建一遍。
const zxcvbn = new ZxcvbnFactory()

const getPasswordStrength = computed(() => {
  const value = unref(valueRef)
  const zxcvbnRef = zxcvbn.check(value) as ZxcvbnResult
  return value ? zxcvbnRef.score : -1
})

const getIconName = computed(() => (unref(textType) === 'password' ? 'ep:hide' : 'ep:view'))
</script>

<template>
  <div :class="prefixCls">
    <UiInput v-model="valueRef" :type="textType" v-bind="$attrs">
      <template #suffix>
        <Icon :icon="getIconName" class="el-input__icon cursor-pointer" @click="changeTextType" />
      </template>
    </UiInput>
    <div
      v-if="strength"
      :class="`${prefixCls}__bar`"
      class="relative mb-6px ml-auto mr-auto mt-10px h-6px bg-[var(--el-text-color-disabled)] rounded-[var(--el-border-radius-base)]"
    >
      <div
        :class="`${prefixCls}__bar--fill`"
        class="absolute w-0 h-[inherit] bg-transparent rounded-[inherit] transition-[width,background-color] duration-[500ms,250ms] ease-[ease-in-out,ease] data-[score=0]:w-[20%] data-[score=0]:bg-danger data-[score=1]:w-[40%] data-[score=1]:bg-danger data-[score=2]:w-[60%] data-[score=2]:bg-warning data-[score=3]:w-[80%] data-[score=3]:bg-success data-[score=4]:w-full data-[score=4]:bg-success"
        :data-score="getPasswordStrength"
      ></div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
$prefix-cls: v-input-password;

.#{$prefix-cls} {
  :deep(.el-input__clear) {
    margin-left: 5px;
  }

  &__bar {
    &::before,
    &::after {
      position: absolute;
      z-index: 10;
      display: block;
      width: 20%;
      height: inherit;
      background-color: transparent;
      border-color: var(--el-color-white);
      border-style: solid;
      border-width: 0 5px;
      content: '';
    }

    &::before {
      left: 20%;
    }

    &::after {
      right: 20%;
    }

  }
}
</style>
