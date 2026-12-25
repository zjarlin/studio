<script setup lang="ts" generic="T">
import { UiCollapseTransition } from '@zjarlin/ui-overlay'
import { computed, ref, useId } from 'vue'
import type { RenderedSection, SectionListSection } from './types.ts'

defineOptions({ name: 'SectionList' })

const props = withDefaults(
  defineProps<{
    sections?: readonly SectionListSection<T>[]
    /**
     * 展开的小节键（`v-model:expanded`）。省略时组件自己维护展开状态，初始全部展开。
     *
     * 键是层级路径：一级是 `section.key`（缺省用索引），二级是 `父键/子键`。
     * 受控用法下，调用方需要在分组变化时补齐新键，否则新小节会以收起状态出现。
     */
    expanded?: readonly string[]
    /** 是否允许点击小节头折叠。默认允许；只读场景可关掉。 */
    collapsible?: boolean
  }>(),
  { sections: () => [], collapsible: true }
)
const emit = defineEmits<{ 'update:expanded': [keys: string[]] }>()

/** 非受控模式只记“被用户收起”的键；新出现的小节因此默认展开。 */
const localCollapsed = ref<string[]>([])

function normalize(sections: readonly SectionListSection<T>[], parent = ''): RenderedSection<T>[] {
  return sections.map((section, index) => {
    const key = parent ? `${parent}/${section.key || index}` : section.key || String(index)
    return {
      ...section,
      key,
      groups: normalize(section.groups ?? [], key)
    }
  })
}

const renderedSections = computed(() => normalize(props.sections))
const allKeys = computed(() => {
  const keys: string[] = []
  const walk = (sections: RenderedSection<T>[]) => {
    for (const section of sections) {
      keys.push(section.key)
      walk(section.groups)
    }
  }
  walk(renderedSections.value)
  return keys
})
const expandedKeys = computed(() => {
  if (props.expanded !== undefined) return new Set(props.expanded)
  const collapsed = new Set(localCollapsed.value)
  return new Set(allKeys.value.filter((key) => !collapsed.has(key)))
})

const instanceId = useId()
const contentId = (key: string) => `${instanceId}-${key.replace(/[^a-zA-Z0-9_-]/g, '-')}`

function toggle(key: string) {
  if (!props.collapsible) return
  if (props.expanded !== undefined) {
    const next = new Set(props.expanded)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    emit('update:expanded', [...next])
    return
  }
  const next = new Set(localCollapsed.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  localCollapsed.value = [...next]
  emit(
    'update:expanded',
    allKeys.value.filter((candidate) => !next.has(candidate))
  )
}
</script>

<template>
  <div class="section-list flex min-w-0 flex-col gap-[10px]">
    <section v-for="section in renderedSections" :key="section.key" class="section-list__section flex min-w-0 flex-col gap-[6px]" :data-section="section.key">
      <component
        :is="collapsible ? 'button' : 'h3'"
        v-if="section.label"
        v-bind="
          collapsible
            ? {
                type: 'button',
                'aria-expanded': expandedKeys.has(section.key),
                'aria-controls': contentId(section.key)
              }
            : {}
        "
        class="section-list__title flex w-full min-w-0 items-baseline gap-[6px] m-0 border-x-0 border-t-0 border-b border-solid border-line-lighter bg-transparent p-0 pb-[3px] text-left text-[12px] font-semibold text-body"
        :class="collapsible ? 'cursor-pointer' : ''"
        @click="toggle(section.key)"
      >
        <span class="section-list__name min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
          {{ section.label }}
        </span>
        <span v-if="section.count !== undefined" class="section-list__count shrink-0 text-placeholder text-[10px] font-mono leading-none">
          {{ section.count }}
        </span>
      </component>

      <UiCollapseTransition>
        <div v-show="expandedKeys.has(section.key)" :id="contentId(section.key)" class="flex min-w-0 flex-col gap-[6px]">
          <template v-if="section.groups.length">
            <div v-for="group in section.groups" :key="group.key" class="section-list__group flex min-w-0 flex-col gap-[6px]">
              <component
                :is="collapsible ? 'button' : 'h4'"
                v-if="group.label"
                v-bind="
                  collapsible
                    ? {
                        type: 'button',
                        'aria-expanded': expandedKeys.has(group.key),
                        'aria-controls': contentId(group.key)
                      }
                    : {}
                "
                class="section-list__subtitle flex w-full min-w-0 items-baseline gap-[6px] m-0 border-0 bg-transparent p-0 pl-[2px] text-left text-[11px] font-medium text-muted"
                :class="collapsible ? 'cursor-pointer' : ''"
                @click="toggle(group.key)"
              >
                <span class="section-list__name min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
                  {{ group.label }}
                </span>
                <span v-if="group.count !== undefined" class="section-list__count shrink-0 text-placeholder text-[10px] font-mono leading-none">
                  {{ group.count }}
                </span>
              </component>

              <UiCollapseTransition>
                <div v-show="expandedKeys.has(group.key)" :id="contentId(group.key)">
                  <slot name="section" :section="group" :items="group.items" :depth="1" />
                </div>
              </UiCollapseTransition>
            </div>
          </template>
          <slot v-else name="section" :section="section" :items="section.items" :depth="0" />
        </div>
      </UiCollapseTransition>
    </section>
  </div>
</template>
