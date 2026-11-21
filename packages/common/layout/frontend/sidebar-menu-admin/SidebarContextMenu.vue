<!-- 左侧菜单的右键菜单 -->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Icon } from '@ui-kit/components/Icon'
import type { SidebarContextMenuItem } from './types'

const props = defineProps<{
    visible: boolean
    x: number
    y: number
    items: SidebarContextMenuItem[]
}>()

const emit = defineEmits<{ select: [key: string]; close: [] }>()

// 纯展示件：只负责把弹出的菜单摆在指针附近，并把选择交回宿主；不访问接口或路由。
const menuRef = ref<HTMLElement>()
const position = ref({ left: 0, top: 0 })

const gutter = 8

const place = async () => {
    position.value = { left: props.x, top: props.y }
    await nextTick()
    const element = menuRef.value
    if (!element) return
    const rect = element.getBoundingClientRect()
    position.value = {
        left: Math.max(gutter, Math.min(props.x, window.innerWidth - rect.width - gutter)),
        top: Math.max(gutter, Math.min(props.y, window.innerHeight - rect.height - gutter))
    }
}

watch(
    () => [props.visible, props.x, props.y],
    () => {
        if (props.visible) void place()
    },
    { immediate: true }
)

const style = computed(() => ({ left: `${position.value.left}px`, top: `${position.value.top}px` }))

const handleKeydown = (event: KeyboardEvent) => {
    if (props.visible && event.key === 'Escape') emit('close')
}

onMounted(() => window.addEventListener('keydown', handleKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', handleKeydown))
</script>

<template>
    <Teleport to="body">
        <div v-if="visible" class="sidebar-context-menu__backdrop" @mousedown="emit('close')"
            @contextmenu.prevent="emit('close')" />
        <ul v-if="visible" ref="menuRef" class="sidebar-context-menu" role="menu" :style="style" @contextmenu.prevent>
            <li v-for="item in items" :key="item.key" role="menuitem" tabindex="0" :class="[
                'sidebar-context-menu__item',
                { 'is-divided': item.divided, 'is-danger': item.danger }
            ]" @click="emit('select', item.key)" @keydown.enter="emit('select', item.key)">
                <Icon v-if="item.icon" :icon="item.icon" class="sidebar-context-menu__icon" />
                <span>{{ item.label }}</span>
            </li>
        </ul>
    </Teleport>
</template>

<style scoped>
.sidebar-context-menu__backdrop {
    position: fixed;
    inset: 0;
    z-index: 2999;
}

.sidebar-context-menu {
    position: fixed;
    z-index: 3000;
    min-width: 168px;
    margin: 0;
    padding: 4px;
    border: 1px solid var(--el-border-color-light);
    border-radius: 6px;
    background: var(--el-bg-color-overlay);
    box-shadow: var(--el-box-shadow-light);
    list-style: none;
}

.sidebar-context-menu__item {
    display: flex;
    align-items: center;
    padding: 6px 12px;
    border-radius: 4px;
    color: var(--el-text-color-regular);
    font-size: 13px;
    line-height: 22px;
    cursor: pointer;
    outline: none;
}

.sidebar-context-menu__icon {
    margin-right: 8px;
}

.sidebar-context-menu__item:hover,
.sidebar-context-menu__item:focus-visible {
    background: var(--el-fill-color-light);
    color: var(--el-color-primary);
}

.sidebar-context-menu__item.is-divided {
    margin-top: 4px;
    border-top: 1px solid var(--el-border-color-lighter);
    border-radius: 0 0 4px 4px;
    padding-top: 8px;
}

.sidebar-context-menu__item.is-danger {
    color: var(--el-color-danger);
}
</style>
