<script setup lang="ts">
import { computed, ref, unref, watch } from 'vue'
import { ElInput } from 'element-plus'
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
    <ElInput v-model="valueRef" :type="textType" v-bind="$attrs">
      <template #suffix>
        <Icon :icon="getIconName" class="el-input__icon cursor-pointer" @click="changeTextType" />
      </template>
    </ElInput>
    <div
      v-if="strength"
      :class="`${prefixCls}__bar`"
      class="relative mb-6px ml-auto mr-auto mt-10px h-6px"
    >
      <div :class="`${prefixCls}__bar--fill`" :data-score="getPasswordStrength"></div>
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
    background-color: var(--el-text-color-disabled);
    border-radius: var(--el-border-radius-base);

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

    &--fill {
      position: absolute;
      width: 0;
      height: inherit;
      background-color: transparent;
      border-radius: inherit;
      transition:
        width 0.5s ease-in-out,
        background 0.25s;

      &[data-score='0'] {
        width: 20%;
        background-color: var(--el-color-danger);
      }

      &[data-score='1'] {
        width: 40%;
        background-color: var(--el-color-danger);
      }

      &[data-score='2'] {
        width: 60%;
        background-color: var(--el-color-warning);
      }

      &[data-score='3'] {
        width: 80%;
        background-color: var(--el-color-success);
      }

      &[data-score='4'] {
        width: 100%;
        background-color: var(--el-color-success);
      }
    }
  }
}
</style>
