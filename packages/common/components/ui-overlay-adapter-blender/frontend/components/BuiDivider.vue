<script setup lang="ts">defineProps<{ content?: string; direction?: string }>()</script>
<template><div class="bui-divider"><slot>{{ content }}</slot></div></template>
