<script setup lang="ts">
import type { Component } from 'vue'
import { nextTick, ref, watch } from 'vue'
import { ArrowDown, ArrowLeft, ArrowRight, Close, RefreshRight } from '@element-plus/icons-vue'

interface TagsViewLabels {
  /** 整条页签导航的无障碍名称。 */
  navigation: string
  scrollLeft: string
  scrollRight: string
  refresh: string
  actions: string
  closeTab: string
  commands: Record<string, string>
}

/**
 * 多页签条：负责页签滚动、激活态、关闭和批量命令。
 *
 * 文案和图标都由调用方注入；本包只保留与宿主无关的交互与结构，
 * 因此不同宿主无需各自复制一套页签渲染。
 */
defineOptions({ name: 'TagsView' })
const props = defineProps<{
  /** key 是页签身份（路由路径），path 是该页签最近一次落点。 */
  tabs: { key: string; path: string; title: string; icon: string }[]
  pinnedKey?: string
  activeKey: string
  showIcons: boolean
  iconFor: (name?: string) => Component | undefined
  labels: TagsViewLabels
}>()
const emit = defineEmits<{
  close: [key: string]
  action: [command: string, key: string]
}>()
const actions = ['refresh', 'closeCurrent', 'closeOther', 'closeLeft', 'closeRight', 'closeAll']
const scroller = ref<HTMLElement>()
const scroll = (direction: number) => {
  scroller.value?.scrollBy({ left: direction * 240, behavior: 'smooth' })
}
watch(
  () => props.activeKey,
  async () => {
    await nextTick()
    const active = scroller.value?.querySelector<HTMLElement>('.is-active')
    if (!active || !scroller.value) return
    const left = active.offsetLeft - scroller.value.offsetLeft
    if (
      left < scroller.value.scrollLeft ||
      left + active.offsetWidth > scroller.value.scrollLeft + scroller.value.clientWidth
    ) {
      scroller.value.scrollTo({ left: Math.max(0, left - 24), behavior: 'smooth' })
    }
  }
)
</script>

<template>
  <nav class="tags-view" :aria-label="props.labels.navigation">
    <button class="tags-tool-button" :aria-label="props.labels.scrollLeft" @click="scroll(-1)">
      <ElIcon>
        <ArrowLeft />
      </ElIcon>
    </button>
    <div ref="scroller" class="tags-scroll">
      <ElDropdown
        v-for="tab in props.tabs"
        :key="tab.key"
        trigger="contextmenu"
        @command="(command: string) => emit('action', command, tab.key)"
      >
        <div class="page-tab" :class="{ 'is-active': props.activeKey === tab.key }">
          <RouterLink :to="tab.path" :aria-current="props.activeKey === tab.key ? 'page' : undefined">
            <ElIcon v-if="props.showIcons" class="tab-icon">
              <component :is="props.iconFor(tab.icon)" />
            </ElIcon>{{ tab.title }}
          </RouterLink>
          <button
            v-if="tab.key !== props.pinnedKey"
            :aria-label="`${props.labels.closeTab} ${tab.title}`"
            @click.stop="emit('close', tab.key)"
          >
            <ElIcon>
              <Close />
            </ElIcon>
          </button>
        </div>
        <template #dropdown>
          <ElDropdownMenu>
            <ElDropdownItem
              v-for="command in actions"
              :key="command"
              :command="command"
              :disabled="command === 'closeCurrent' && tab.key === props.pinnedKey"
            >
              {{ props.labels.commands[command] }}
            </ElDropdownItem>
          </ElDropdownMenu>
        </template>
      </ElDropdown>
    </div>
    <button class="tags-tool-button" :aria-label="props.labels.scrollRight" @click="scroll(1)">
      <ElIcon>
        <ArrowRight />
      </ElIcon>
    </button>
    <button
      class="tags-tool-button"
      :aria-label="props.labels.refresh"
      @click="emit('action', 'refresh', props.activeKey)"
    >
      <ElIcon>
        <RefreshRight />
      </ElIcon>
    </button>
    <ElDropdown @command="(command: string) => emit('action', command, props.activeKey)">
      <button class="tags-tool-button" :aria-label="props.labels.actions">
        <ElIcon>
          <ArrowDown />
        </ElIcon>
      </button>
      <template #dropdown>
        <ElDropdownMenu>
          <ElDropdownItem
            v-for="command in actions"
            :key="command"
            :command="command"
            :disabled="command === 'closeCurrent' && props.activeKey === props.pinnedKey"
          >
            {{ props.labels.commands[command] }}
          </ElDropdownItem>
        </ElDropdownMenu>
      </template>
    </ElDropdown>
  </nav>
</template>
