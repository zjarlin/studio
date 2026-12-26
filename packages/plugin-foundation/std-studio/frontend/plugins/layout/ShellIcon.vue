<script setup lang="ts">
// 底座顶栏图标：与组态工作台的彩色 SVG 图标同一画风（填充色块 + 深色描边 + 亮部），
// 不再混用 Element Plus 的单色线性图标。尺寸由外层 font-size 决定（1em），
// 与 `.icon-button` / page-agent 顶栏位共用 `--top-icon-font-size`。
defineProps<{
  name: 'search' | 'agent' | 'market' | 'settings' | 'theme-light' | 'theme-dark' | 'fullscreen' | 'collapse'
}>()
</script>

<template>
  <svg class="shell-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <g v-if="name === 'search'">
      <circle cx="10.4" cy="10.4" r="6.4" fill="#DBEAFE" stroke="#2563EB" stroke-width="1.6" />
      <circle cx="10.4" cy="10.4" r="3.4" fill="#EFF6FF" stroke="#93C5FD" stroke-width="1" />
      <path d="M7.4 8.1a4.3 4.3 0 0 1 2.5-1.5" stroke="#60A5FA" stroke-width="1.2" stroke-linecap="round" />
      <path d="m15.4 15.4 4.4 4.4" stroke="#1D4ED8" stroke-width="3.2" stroke-linecap="round" />
      <path d="m15.6 15.6 3.7 3.7" stroke="#60A5FA" stroke-width="1.2" stroke-linecap="round" />
    </g>

    <g v-else-if="name === 'agent'">
      <path d="M3 7.2C3 5.99 3.99 5 5.2 5h9.6C16.01 5 17 5.99 17 7.2v5.6c0 1.21-.99 2.2-2.2 2.2H8.6L5.9 18v-3H5.2C3.99 15 3 14.01 3 12.8V7.2Z"
        fill="#3B82F6" stroke="#1D4ED8" stroke-width="1.4" stroke-linejoin="round" />
      <path d="M5.2 7.4c.5-1 1.4-1.6 2.5-1.8" stroke="#BFDBFE" stroke-width="1.1" stroke-linecap="round" />
      <circle cx="6.9" cy="10" r="1.05" fill="#FFFFFF" />
      <circle cx="10" cy="10" r="1.05" fill="#FFFFFF" />
      <circle cx="13.1" cy="10" r="1.05" fill="#FFFFFF" />
      <path d="m19.2 2.4.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9.9-2.1Z"
        fill="#FDE047" stroke="#D97706" stroke-width=".7" stroke-linejoin="round" />
    </g>

    <g v-else-if="name === 'market'">
      <rect x="3.5" y="3.5" width="7.6" height="7.6" rx="2" fill="#3B82F6" stroke="#1D4ED8" stroke-width="1" />
      <rect x="12.9" y="3.5" width="7.6" height="7.6" rx="2" fill="#22C55E" stroke="#15803D" stroke-width="1" />
      <rect x="3.5" y="12.9" width="7.6" height="7.6" rx="2" fill="#F59E0B" stroke="#C2410C" stroke-width="1" />
      <rect x="12.9" y="12.9" width="7.6" height="7.6" rx="2" fill="#8B5CF6" stroke="#6D28D9" stroke-width="1" />
      <path d="M5.6 5.6h2.2M15 5.6h2.2" stroke="#FFFFFF" stroke-width=".9" stroke-linecap="round" opacity=".75" />
    </g>

    <g v-else-if="name === 'settings'" transform="scale(.857)">
      <path d="M11.7 3.2h4.6l.7 2.5c.9.3 1.7.7 2.4 1.2l2.3-1.1 2.3 3.9-1.9 1.7c.2.9.2 1.8 0 2.7l1.9 1.7-2.3 3.9-2.3-1.1c-.7.5-1.5.9-2.4 1.2l-.7 2.5h-4.6l-.7-2.5c-.9-.3-1.7-.7-2.4-1.2l-2.3 1.1L4 18.5l1.9-1.7a9.8 9.8 0 0 1 0-2.7L4 12.4l2.3-3.9 2.3 1.1c.7-.5 1.5-.9 2.4-1.2l.7-2.5Z"
        fill="#3B82F6" stroke="#1D4ED8" stroke-width="1.2" stroke-linejoin="round" />
      <circle cx="14" cy="14" r="4.2" fill="#FDE047" stroke="#F59E0B" stroke-width="1.2" />
      <circle cx="14" cy="14" r="1.5" fill="#FFFFFF" />
      <path d="M9.4 8.2c1.4-1 3-1.6 4.8-1.6" stroke="#BFDBFE" stroke-width="1.3" stroke-linecap="round" />
    </g>

    <g v-else-if="name === 'theme-light'">
      <circle cx="12" cy="12" r="4.3" fill="#FDE047" stroke="#F59E0B" stroke-width="1.4" />
      <circle cx="10.7" cy="10.5" r="1.2" fill="#FEF9C3" />
      <path d="M12 2.8v2.2M12 19v2.2M2.8 12H5M19 12h2.2M5.5 5.5l1.6 1.6M16.9 16.9l1.6 1.6M18.5 5.5l-1.6 1.6M7.1 16.9l-1.6 1.6"
        stroke="#F59E0B" stroke-width="1.9" stroke-linecap="round" />
    </g>

    <g v-else-if="name === 'theme-dark'">
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" fill="#A78BFA" stroke="#6D28D9"
        stroke-width="1.4" stroke-linejoin="round" />
      <path d="M18.2 4.6v2.2M17.1 5.7h2.2" stroke="#F59E0B" stroke-width="1.2" stroke-linecap="round" />
      <circle cx="20.4" cy="9.4" r=".9" fill="#FDE047" stroke="#D97706" stroke-width=".5" />
    </g>

    <g v-else-if="name === 'fullscreen'">
      <rect x="9" y="9" width="6" height="6" rx="1.2" fill="#67E8F9" stroke="#0891B2" stroke-width="1.1" />
      <path d="M3.6 9.6V3.6h6M14.4 3.6h6v6M20.4 14.4v6h-6M9.6 20.4h-6v-6"
        stroke="#3B82F6" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
    </g>

    <g v-else-if="name === 'collapse'">
      <rect x="4" y="3" width="16" height="18" rx="4" fill="#EFF6FF" stroke="#60A5FA" stroke-width="1.3" />
      <path d="M8.4 14.6 12 10.8l3.6 3.8" stroke="#2563EB" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M8.6 17.8h6.8" stroke="#F59E0B" stroke-width="2.2" stroke-linecap="round" />
    </g>
  </svg>
</template>

<style scoped>
.shell-icon {
  display: block;
  width: 1em;
  height: 1em;
  flex: none;
}
</style>
