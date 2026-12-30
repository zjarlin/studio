<script setup lang="ts">
defineOptions({ name: 'ContentCard', inheritAttrs: false })
defineProps<{ compact?: boolean }>()
</script>

<template>
  <!--
    互斥属性（display / 圆角 / border-color / padding / margin）走两套整串分支，
    不要写成「基础类 + 覆盖类」：presetWind3 的生成顺序不保证后写覆盖先写
    （实测 `.flex` 排在 `.grid` 之后、`.rounded-xl` 排在 `.rounded` 之后），
    叠着写会让 compact 形态静默退回常规卡片。
  -->
  <article
    v-bind="$attrs"
    class="content-card min-w-0 overflow-hidden border border-solid bg-surface transition-[border-color,box-shadow] duration-160 ease-[ease] motion-reduce:transition-none hover:border-primary-light-5 hover:shadow-light focus-within:border-primary-light-5 focus-within:shadow-light"
    :class="compact
      ? 'grid grid-cols-[22px_minmax(0,1fr)_auto] items-center gap-[4px] rounded-[4px] border-transparent px-[3px] py-[2px]'
      : 'flex flex-col rounded-[12px] border-line'"
  >
    <div
      v-if="$slots.preview"
      class="content-card__preview flex items-center justify-center overflow-hidden bg-fill"
      :class="compact ? 'size-[22px] m-0 rounded-[3px]' : 'h-[144px] m-[10px_10px_0] rounded-[8px]'"
    >
      <slot name="preview" />
    </div>
    <div
      class="content-card__body grid content-start-any min-w-0"
      :class="compact ? 'p-0 gap-0' : 'gap-[8px] p-[14px]'"
    >
      <slot />
    </div>
    <footer
      v-if="$slots.actions"
      class="content-card__actions flex flex-wrap items-center justify-end"
      :class="compact ? 'm-0 gap-[2px] p-0' : 'mt-auto gap-[8px] border-t border-solid border-line-extra px-[14px] py-[10px]'"
    >
      <slot name="actions" />
    </footer>
  </article>
</template>
