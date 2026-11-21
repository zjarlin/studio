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
    class="card-matrix"
    :style="{
      '--card-matrix-min-column-width': props.minColumnWidth,
      '--card-matrix-gap': props.gap,
    }"
  >
    <div
      v-for="(item, index) in props.items"
      :key="props.keyOf?.(item, index) ?? index"
      class="card-matrix-item"
    >
      <slot :item="item" :index="index" />
    </div>
  </div>
</template>

<style scoped>
.card-matrix {
  display: grid;
  grid-template-columns: repeat(
    auto-fill,
    minmax(min(var(--card-matrix-min-column-width), 100%), 1fr)
  );
  grid-auto-rows: min-content;
  align-content: start;
  gap: var(--card-matrix-gap);
  min-width: 0;
}

.card-matrix-item {
  min-width: 0;
}
</style>
