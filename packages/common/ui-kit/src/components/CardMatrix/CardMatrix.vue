<script setup lang="ts">
defineOptions({ name: 'CardMatrix' })
</script>

<template>
  <div class="card-matrix"><slot /></div>
</template>

<style scoped>
.card-matrix {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(260px, 100%), 1fr));
  grid-auto-rows: min-content;
  align-content: start;
  gap: 16px;
  min-width: 0;
}
</style>
