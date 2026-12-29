import { defineComponent, h, inject, nextTick, onBeforeUnmount, onMounted, provide, ref, watch, type Component, type InjectionKey, type PropType, type Ref } from 'vue'

interface MenuContext {
  active: Ref<string>
  mode: () => string
  collapsed: () => boolean
  /** 菜单当前展开着的那一个子菜单 index；同一层级永远只展开一个。 */
  opened: Ref<string>
  select: (index: string) => void
}

const MENU_CONTEXT: InjectionKey<MenuContext> = Symbol('bui-menu-context')

export const BuiMenu = defineComponent({
  name: 'BuiMenu',
  inheritAttrs: false,
  emits: ['select'],
  props: {
    defaultActive: { type: String, default: '' },
    mode: { type: String, default: 'vertical' },
    collapse: { type: Boolean, default: false },
  },
  setup(props, { attrs, emit, slots }) {
    const active = ref(props.defaultActive)
    watch(() => props.defaultActive, (value) => { active.value = value })
    // 每个子菜单把展开态推导成「菜单记的是不是我」；菜单只记「现在谁展开」这一项，
    // 手风琴、横向下拉互斥与点击菜单项后收起都靠它，被挤掉的子菜单自己收起。
    const openedIndex = ref('')
    provide(MENU_CONTEXT, {
      active,
      mode: () => props.mode,
      collapsed: () => props.collapse,
      opened: openedIndex,
      select(index) {
        active.value = index
        openedIndex.value = ''
        emit('select', index)
      },
    })
    return () => h('div', {
      ...attrs,
      class: ['bui-menu', `is-${props.mode}`, { 'is-collapsed': props.collapse }, attrs.class],
      role: 'menu',
    }, slots.default?.())
  },
})

export const BuiMenuItem = defineComponent({
  name: 'BuiMenuItem',
  inheritAttrs: false,
  emits: ['click'],
  props: {
    index: { type: String, required: true },
    disabled: Boolean,
    divided: Boolean,
    title: { type: String, default: '' },
  },
  setup(props, { attrs, emit, slots }) {
    const menu = inject(MENU_CONTEXT)
    const active = () => menu?.active.value === props.index
    const onClick = (event: MouseEvent) => {
      if (props.disabled) return
      emit('click', event)
      menu?.select(props.index)
    }
    return () => h('button', {
      ...attrs,
      type: 'button',
      disabled: props.disabled || undefined,
      class: ['bui-menu__item', { 'is-active': active(), 'is-disabled': props.disabled, 'is-divided': props.divided }, attrs.class],
      role: 'menuitem',
      'aria-current': active() ? 'page' : undefined,
      onClick,
    }, slots.title
      ? [h('span', { class: 'bui-menu__icon' }, slots.default?.()), h('span', { class: 'bui-menu__label' }, slots.title())]
      : slots.default?.() ?? props.title)
  },
})

export const BuiSubMenu = defineComponent({
  name: 'BuiSubMenu',
  inheritAttrs: false,
  props: {
    index: { type: String, required: true },
    title: { type: String, default: '' },
    disabled: Boolean,
  },
  setup(props, { attrs, slots }) {
    const menu = inject(MENU_CONTEXT)
    const expanded = ref(menu?.opened.value === props.index)
    const title = ref<HTMLButtonElement>()
    const children = ref<HTMLDivElement>()
    const horizontal = () => menu?.mode() === 'horizontal'
    const active = () => {
      const value = menu?.active.value ?? ''
      return value === props.index || value.startsWith(`${props.index}/`) || value.startsWith(`${props.index}:`)
    }
    // 横向浮层在标题下方左对齐；右侧超出视口时向左收，底部不够时向上翻（用 bottom 贴标题上沿）。
    const place = () => {
      const anchor = title.value
      const panel = children.value
      if (!horizontal() || !anchor || !panel) return
      const rect = anchor.getBoundingClientRect()
      const viewport = document.documentElement.clientWidth
      const below = window.innerHeight - rect.bottom
      const above = rect.top
      const height = panel.offsetHeight + 4
      panel.style.minWidth = `${Math.max(160, rect.width)}px`
      const fitsBelow = below >= height || below >= above
      panel.style.top = fitsBelow ? `${rect.bottom}px` : 'auto'
      panel.style.bottom = fitsBelow ? 'auto' : `${window.innerHeight - rect.top}px`
      const popupWidth = panel.offsetWidth + 8
      panel.style.left = `${Math.max(4, Math.min(rect.left, viewport - popupWidth))}px`
    }
    // 展开唯一的来源是菜单的 opened：被别人抢走、点菜单项清空、或点击菜单外，这里跟着收起。
    watch(() => menu?.opened.value, (value) => {
      const next = value === props.index
      if (next === expanded.value) return
      expanded.value = next
      // 浮层 div 由 v-if 渲染，必须等这一拍 DOM 出来后再量尺寸和定位；
      // 同步调用时 children 还是空的，浮层会停留在标题旁的静态位置而被别的层遮住。
      if (next) nextTick(place)
    })
    const toggle = () => {
      if (props.disabled || !menu) return
      menu.opened.value = expanded.value ? '' : props.index
    }
    const onOutside = (event: MouseEvent) => {
      const target = event.target instanceof Node ? event.target : null
      if (target && (title.value?.contains(target) || children.value?.contains(target))) return
      if (expanded.value && menu) menu.opened.value = ''
    }
    onMounted(() => {
      document.addEventListener('click', onOutside, true)
      if (expanded.value) place()
    })
    onBeforeUnmount(() => document.removeEventListener('click', onOutside, true))
    return () => h('div', {
      ...attrs,
      class: ['bui-menu__submenu', { 'is-expanded': expanded.value, 'is-active': active() }, attrs.class],
    }, [
      h('button', {
        ref: title,
        type: 'button',
        class: 'bui-menu__item bui-menu__submenu-title',
        disabled: props.disabled || undefined,
        'aria-expanded': String(expanded.value),
        onClick: toggle,
      }, [
        h('span', { class: 'bui-menu__icon' }, slots.title?.()),
        expanded.value ? h('span', { class: 'bui-menu__chevron' }, '▾') : h('span', { class: 'bui-menu__chevron' }, '▸'),
      ]),
      expanded.value ? h('div', { ref: children, class: 'bui-menu__children', role: 'group' }, slots.default?.()) : null,
    ])
  },
})

export const BuiAvatar = defineComponent({
  name: 'BuiAvatar',
  inheritAttrs: false,
  props: {
    size: { type: [Number, String], default: 32 },
    src: { type: String, default: '' },
    icon: { type: [Object, Function], default: undefined },
    alt: { type: String, default: '' },
  },
  setup(props, { attrs, slots }) {
    const size = () => typeof props.size === 'number' ? `${props.size}px` : props.size
    return () => h('span', {
      ...attrs,
      class: ['bui-avatar', attrs.class],
      style: [attrs.style, { width: size(), height: size(), fontSize: `calc(${size()} * .55)` }],
    }, props.src
      ? h('img', { src: props.src, alt: props.alt })
      : props.icon
        ? h(props.icon as Component)
        : slots.default?.() ?? props.alt.slice(0, 1))
  },
})

export const BuiBreadcrumb = defineComponent({
  name: 'BuiBreadcrumb',
  inheritAttrs: false,
  props: { separator: { type: String, default: '/' } },
  setup(props, { attrs, slots }) {
    provide('bui-breadcrumb-separator', props.separator)
    return () => h('nav', { ...attrs, class: ['bui-breadcrumb', attrs.class], 'aria-label': attrs['aria-label'] ?? 'breadcrumb' }, slots.default?.())
  },
})

export const BuiBreadcrumbItem = defineComponent({
  name: 'BuiBreadcrumbItem',
  inheritAttrs: false,
  props: { to: { type: [String, Object], default: undefined } },
  setup(props, { attrs, slots }) {
    const separator = inject('bui-breadcrumb-separator', '/')
    const content = slots.default?.()
    const item = props.to
      ? h('a', { href: typeof props.to === 'string' ? props.to : (props.to as { path?: string }).path ?? '#', class: 'bui-breadcrumb__link' }, content)
      : h('span', { class: 'bui-breadcrumb__text' }, content)
    return () => h('span', { ...attrs, class: ['bui-breadcrumb__item', attrs.class] }, [item, h('span', { class: 'bui-breadcrumb__separator', 'aria-hidden': 'true' }, separator)])
  },
})

export const BuiDescriptions = defineComponent({
  name: 'BuiDescriptions',
  inheritAttrs: false,
  props: { column: { type: Number, default: 3 }, border: Boolean },
  setup(props, { attrs, slots }) {
    return () => h('div', {
      ...attrs,
      class: ['bui-descriptions', { 'is-bordered': props.border }, attrs.class],
      style: [attrs.style, { gridTemplateColumns: `repeat(${Math.max(1, props.column)}, minmax(0, 1fr))` }],
    }, slots.default?.())
  },
})

export const BuiDescriptionsItem = defineComponent({
  name: 'BuiDescriptionsItem',
  inheritAttrs: false,
  props: { label: { type: String, default: '' }, span: { type: Number, default: 1 } },
  setup(props, { attrs, slots }) {
    return () => h('div', { ...attrs, class: ['bui-descriptions__item', attrs.class], style: [attrs.style, { gridColumn: `span ${Math.max(1, props.span)}` }] }, [
      h('span', { class: 'bui-descriptions__label' }, props.label),
      h('span', { class: 'bui-descriptions__value' }, slots.default?.()),
    ])
  },
})

export const BuiLink = defineComponent({
  name: 'BuiLink',
  inheritAttrs: false,
  emits: ['click'],
  props: { href: { type: String, default: '' }, target: { type: String, default: '' }, disabled: Boolean },
  setup(props, { attrs, emit, slots }) {
    return () => h('a', {
      ...attrs,
      href: props.disabled ? undefined : props.href || undefined,
      target: props.target || undefined,
      class: ['bui-link', { 'is-disabled': props.disabled }, attrs.class],
      onClick: (event: MouseEvent) => !props.disabled && emit('click', event),
    }, slots.default?.())
  },
})

export const BuiSpace = defineComponent({
  name: 'BuiSpace',
  inheritAttrs: false,
  props: { direction: { type: String, default: 'horizontal' }, size: { type: [String, Number], default: 8 }, wrap: Boolean },
  setup(props, { attrs, slots }) {
    const gap = () => typeof props.size === 'number' ? `${props.size}px` : props.size
    return () => h('div', {
      ...attrs,
      class: ['bui-space', { 'is-vertical': props.direction === 'vertical', 'is-wrap': props.wrap }, attrs.class],
      style: { gap: gap() },
    }, slots.default?.())
  },
})

export const BuiText = defineComponent({
  name: 'BuiText',
  inheritAttrs: false,
  props: { type: { type: String, default: '' }, size: { type: String, default: '' }, truncate: Boolean, tag: { type: String, default: 'span' } },
  setup(props, { attrs, slots }) {
    return () => h(props.tag, {
      ...attrs,
      class: ['bui-text', props.type ? `is-${props.type}` : '', props.size ? `is-${props.size}` : '', { 'is-truncated': props.truncate }, attrs.class],
    }, slots.default?.())
  },
})

export const BuiSkeleton = defineComponent({
  name: 'BuiSkeleton',
  inheritAttrs: false,
  props: { rows: { type: Number, default: 3 }, animated: Boolean, loading: { type: Boolean, default: true } },
  setup(props, { attrs, slots }) {
    return () => props.loading
      ? h('div', { ...attrs, class: ['bui-skeleton', { 'is-animated': props.animated }, attrs.class] }, slots.default?.() ?? Array.from({ length: Math.max(1, props.rows) }, () => h('div', { class: 'bui-skeleton__row' })))
      : slots.default?.()
  },
})

export const BuiSkeletonItem = defineComponent({
  name: 'BuiSkeletonItem',
  inheritAttrs: false,
  props: { variant: { type: String, default: 'text' } },
  setup(props, { attrs }) {
    return () => h('div', { ...attrs, class: ['bui-skeleton__item', `is-${props.variant}`, attrs.class] })
  },
})

export const BuiResult = defineComponent({
  name: 'BuiResult',
  inheritAttrs: false,
  props: { title: { type: String, default: '' }, subTitle: { type: String, default: '' }, icon: { type: String, default: '' } },
  setup(props, { attrs, slots }) {
    return () => h('section', { ...attrs, class: ['bui-result', attrs.class] }, [
      h('div', { class: 'bui-result__icon' }, slots.icon?.() ?? (props.icon === 'warning' ? '!' : '✓')),
      h('h3', { class: 'bui-result__title' }, props.title),
      props.subTitle ? h('p', { class: 'bui-result__subtitle' }, props.subTitle) : null,
      slots.extra ? h('div', { class: 'bui-result__extra' }, slots.extra()) : null,
    ])
  },
})

export const BuiRate = defineComponent({
  name: 'BuiRate',
  inheritAttrs: false,
  emits: ['update:modelValue', 'change'],
  props: { modelValue: { type: Number, default: 0 }, max: { type: Number, default: 5 }, disabled: Boolean, size: { type: [String, Number], default: 18 } },
  setup(props, { attrs, emit }) {
    const set = (value: number) => {
      if (props.disabled) return
      emit('update:modelValue', value)
      emit('change', value)
    }
    return () => h('span', { ...attrs, class: ['bui-rate', attrs.class], role: 'radiogroup' }, Array.from({ length: props.max }, (_, i) => h('button', {
      type: 'button', class: ['bui-rate__item', { 'is-active': i < props.modelValue }], disabled: props.disabled,
      'aria-label': `${i + 1}`, onClick: () => set(i + 1),
    }, '★')))
  },
})

export const BuiTimeInput = defineComponent({
  name: 'BuiTimeInput',
  inheritAttrs: false,
  emits: ['update:modelValue', 'change'],
  props: { modelValue: { type: String, default: '' }, disabled: Boolean, clearable: Boolean, placeholder: { type: String, default: '' } },
  setup(props, { attrs, emit }) {
    return () => h('input', {
      ...attrs,
      type: 'time',
      value: props.modelValue,
      disabled: props.disabled,
      placeholder: props.placeholder,
      class: ['bui-input__inner', 'bui-time-input', attrs.class],
      onInput: (event: Event) => emit('update:modelValue', (event.target as HTMLInputElement).value),
      onChange: (event: Event) => emit('change', (event.target as HTMLInputElement).value),
    })
  },
})

export const BuiCheckboxButton = defineComponent({
  name: 'BuiCheckboxButton',
  inheritAttrs: false,
  emits: ['update:modelValue', 'change'],
  props: { modelValue: Boolean, value: { type: null, default: undefined }, disabled: Boolean, label: { type: String, default: '' } },
  setup(props, { attrs, emit, slots }) {
    return () => h('button', {
      ...attrs,
      type: 'button',
      disabled: props.disabled,
      class: ['bui-radio-button', { 'is-checked': props.modelValue }, attrs.class],
      onClick: () => {
        if (props.disabled) return
        emit('update:modelValue', true)
        emit('change', true)
      },
    }, slots.default?.() ?? props.label)
  },
})

export const BuiUpload = defineComponent({
  name: 'BuiUpload',
  inheritAttrs: false,
  emits: ['change'],
  props: { disabled: Boolean, multiple: Boolean, accept: { type: String, default: '' } },
  setup(props, { attrs, emit, slots }) {
    const choose = () => {
      const input = document.createElement('input')
      input.type = 'file'
      input.multiple = props.multiple
      input.accept = props.accept
      input.onchange = () => {
        const files = [...(input.files ?? [])].map((raw) => ({ name: raw.name, raw, percentage: 0, status: 'ready' as const, size: raw.size, uid: Date.now() }))
        if (files.length) emit('change', files)
      }
      input.click()
    }
    return () => h('span', { ...attrs, class: ['bui-upload', attrs.class] }, [
      h('button', { type: 'button', class: 'bui-button', disabled: props.disabled, onClick: choose }, slots.trigger?.() ?? '选择文件'),
      slots.default?.(),
    ])
  },
})

export const BuiTransfer = defineComponent({
  name: 'BuiTransfer',
  inheritAttrs: false,
  emits: ['update:modelValue', 'change'],
  props: { modelValue: { type: Array, default: () => [] }, data: { type: Array, default: () => [] }, disabled: Boolean },
  setup(props, { attrs, emit }) {
    return () => h('div', { ...attrs, class: ['bui-transfer', attrs.class] }, (props.data as Array<{ label?: string; key?: string | number }>).map((item) => h('span', { class: 'bui-tag' }, item.label ?? String(item.key ?? ''))))
  },
})

interface CollapseContext {
  active: Ref<string[]>
  toggle: (name: string) => void
}
const COLLAPSE_CONTEXT: InjectionKey<CollapseContext> = Symbol('bui-collapse-context')

export const BuiCollapse = defineComponent({
  name: 'BuiCollapse',
  inheritAttrs: false,
  emits: ['update:modelValue', 'change'],
  props: { modelValue: { type: [String, Array] as PropType<string | string[]>, default: '' }, accordion: Boolean },
  setup(props, { attrs, emit, slots }) {
    const active = ref<string[]>(Array.isArray(props.modelValue) ? [...props.modelValue] : props.modelValue ? [props.modelValue] : [])
    watch(() => props.modelValue, (value) => {
      active.value = Array.isArray(value) ? [...value] : value ? [value] : []
    })
    const commit = () => emit('update:modelValue', props.accordion ? active.value[0] ?? '' : [...active.value])
    const toggle = (name: string) => {
      const opened = active.value.includes(name)
      if (props.accordion) active.value = opened ? [] : [name]
      else active.value = opened ? active.value.filter((item) => item !== name) : [...active.value, name]
      commit()
      emit('change', active.value)
    }
    provide(COLLAPSE_CONTEXT, { active, toggle })
    return () => h('div', { ...attrs, class: ['bui-collapse', attrs.class] }, slots.default?.())
  },
})

export const BuiCollapseItem = defineComponent({
  name: 'BuiCollapseItem',
  inheritAttrs: false,
  props: { name: { type: String, default: '' }, title: { type: String, default: '' }, disabled: Boolean },
  setup(props, { attrs, slots }) {
    const context = inject(COLLAPSE_CONTEXT, null)
    const local = ref(false)
    const name = () => props.name || props.title
    const expanded = () => context ? context.active.value.includes(name()) : local.value
    const toggle = () => {
      if (props.disabled) return
      if (context) context.toggle(name())
      else local.value = !local.value
    }
    return () => h('section', { ...attrs, class: ['bui-collapse__item', { 'is-expanded': expanded() }, attrs.class] }, [
      h('button', { type: 'button', class: 'bui-collapse__title', disabled: props.disabled || undefined, 'aria-expanded': String(expanded()), onClick: toggle }, [
        slots.title?.() ?? props.title,
        h('span', { class: 'bui-collapse__chevron' }, expanded() ? '▾' : '▸'),
      ]),
      expanded() ? h('div', { class: 'bui-collapse__content' }, slots.default?.()) : null,
    ])
  },
})

export const BuiSegmented = defineComponent({
  name: 'BuiSegmented',
  inheritAttrs: false,
  emits: ['update:modelValue', 'change'],
  props: { modelValue: { type: null, default: '' }, options: { type: Array, default: () => [] }, disabled: Boolean, size: { type: String, default: 'default' } },
  setup(props, { attrs, emit }) {
    const choose = (value: unknown) => {
      if (props.disabled) return
      emit('update:modelValue', value)
      emit('change', value)
    }
    return () => h('div', { ...attrs, class: ['bui-segmented', attrs.class], role: 'tablist' }, (props.options as Array<{ label?: string; value?: unknown; disabled?: boolean }>).map((option) => h('button', {
      type: 'button',
      role: 'tab',
      disabled: props.disabled || option.disabled,
      'aria-selected': option.value === props.modelValue,
      class: ['bui-segmented__item', { 'is-active': option.value === props.modelValue }],
      onClick: () => choose(option.value),
    }, option.label ?? String(option.value))))
  },
})

export const BuiImage = defineComponent({
  name: 'BuiImage',
  inheritAttrs: false,
  props: { src: { type: String, default: '' }, alt: { type: String, default: '' }, fit: { type: String, default: 'cover' } },
  setup(props, { attrs }) {
    return () => h('img', { ...attrs, src: props.src, alt: props.alt, class: ['bui-image', attrs.class], style: { objectFit: props.fit } })
  },
})

export const BuiAutoResizer = defineComponent({
  name: 'BuiAutoResizer',
  inheritAttrs: false,
  setup(_, { attrs, slots }) {
    return () => h('div', { ...attrs, class: ['bui-auto-resizer', attrs.class] }, slots.default?.({ width: 1200, height: 1000 }))
  },
})

export const BuiTableV2 = defineComponent({
  name: 'BuiTableV2',
  inheritAttrs: false,
  props: { columns: { type: Array, default: () => [] }, data: { type: Array, default: () => [] }, rowKey: { type: [String, Function], default: 'id' }, expandedRowKeys: { type: Array, default: () => [] } },
  setup(props, { attrs }) {
    const flatten = (items: unknown[], level = 0): Array<{ row: Record<string, unknown>; level: number }> => items.flatMap((value) => {
      const row = value as Record<string, unknown>
      const children = Array.isArray(row.children) ? row.children : []
      return [{ row, level }, ...flatten(children, level + 1)]
    })
    return () => h('div', { ...attrs, class: ['bui-table-v2', attrs.class] }, h('table', { class: 'bui-table' }, [
      h('thead', null, h('tr', null, (props.columns as Array<{ key?: string; title?: string; label?: string }>).map((column) => h('th', null, column.title ?? column.label ?? column.key)))),
      h('tbody', null, flatten(props.data as unknown[]).map(({ row, level }) => h('tr', null, (props.columns as Array<{ key?: string; title?: string; label?: string; dataKey?: string; cellRenderer?: (props: { cellData: unknown; rowData: unknown }) => unknown }>).map((column) => {
        const value = row[column.dataKey ?? column.key ?? '']
        const rendered = column.cellRenderer ? column.cellRenderer({ cellData: value, rowData: row }) : value
        return h('td', { style: { paddingLeft: `${8 + level * 16}px` } }, typeof rendered === 'object' && rendered !== null ? rendered as never : String(rendered ?? ''))
      })))),
    ]))
  },
})
