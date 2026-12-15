<script setup lang="ts" generic="T">
defineOptions({ name: "CardMatrix" });

const props = withDefaults(
  defineProps<{
    items: readonly T[];
    minColumnWidth?: string;
    gap?: string;
    keyOf?: (item: T, index: number) => string | number;
  }>(),
  {
    minColumnWidth: "260px",
    gap: "16px",
  },
);
</script>

<template>
  <div
    class="card-matrix grid min-w-0 auto-rows-min content-start-any gap-[var(--card-matrix-gap)] grid-cols-[repeat(auto-fill,minmax(min(var(--card-matrix-min-column-width),100%),1fr))]"
    :style="{
      '--card-matrix-min-column-width': props.minColumnWidth,
      '--card-matrix-gap': props.gap,
    }"
  >
    <div
      v-for="(item, index) in props.items"
      :key="props.keyOf?.(item, index) ?? index"
      class="card-matrix-item min-w-0"
    >
      <slot :item="item" :index="index" />
    </div>
  </div>
</template>
