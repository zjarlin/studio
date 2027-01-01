import { computed, defineComponent, getCurrentInstance, h, inject, nextTick, onBeforeUnmount, onMounted, provide, ref, watch, type Component, type InjectionKey, type PropType, type Ref } from 'vue'

interface MenuContext {
  active: Ref<string>
  mode: () => string
  collapsed: () => boolean
  /** 菜单当前展开着的那一个子菜单 index；同一层级永远只展开一个。 */
  opened: Ref<string>
  select: (index: string) => void
  /** 横向浮层里，当前悬停展开的路径（`parent/child/index`）；悬停互斥、点击清空。 */
  hoverPath: Ref<string>
}

const MENU_CONTEXT: InjectionKey<MenuContext> = Symbol('bui-menu-context')
/** 子菜单在菜单树里的路径：`a` → `a/b` → `a/b/c`，横向浮层按它判断谁展开。 */
const SUBMENU_PATH: InjectionKey<string> = Symbol('bui-submenu-path')

export const BuiMenu = defineComponent({
  name: 'BuiMenu',
  inheritAttrs: false,
  emits: ['select'],
  props: {
    defaultActive: { type: String, default: '' },
    mode: { type: String, default: 'vertical' },
    collapse: { type: Boolean, default: false },
    // 无头 NavigationMenu 传下来的 Element Plus 属性；不声明的话会落进 $attrs，
    // 被 `{ ...attrs }` 原样铺到最外层 div 上（background-color 等变成内联样式）。
    backgroundColor: { type: String, default: undefined },
    textColor: { type: String, default: undefined },
    activeTextColor: { type: String, default: undefined },
    uniqueOpened: { type: Boolean, default: undefined },
    ellipsis: { type: Boolean, default: undefined },
    popperClass: { type: String, default: undefined },
    popperOffset: { type: Number, default: undefined },
    closeOnClickOutside: { type: Boolean, default: undefined },
    collapseTransition: { type: Boolean, default: undefined },
    showTimeout: { type: Number, default: undefined },
    hideTimeout: { type: Number, default: undefined },
    router: { type: Boolean, default: undefined },
  },
  setup(props, { attrs, emit, slots }) {
    const active = ref(props.defaultActive)
    watch(() => props.defaultActive, (value) => { active.value = value })
    // 每个子菜单把展开态推导成「菜单记的是不是我」；菜单只记「现在谁展开」这一项，
    // 手风琴、横向下拉互斥与点击菜单项后收起都靠它，被挤掉的子菜单自己收起。
    const openedIndex = ref('')
    const hoverPath = ref('')
    provide(MENU_CONTEXT, {
      active,
      mode: () => props.mode,
      collapsed: () => props.collapse,
      opened: openedIndex,
      hoverPath,
      select(index) {
        active.value = index
        openedIndex.value = ''
        hoverPath.value = ''
        emit('select', index)
      },
    })
    return () => {
      // 注意：这里必须把 props 声明的 Element Plus 属性从 attrs 里摘掉，否则
      // `background-color: transparent` 等会被 Vue 作为内联样式铺到根 div 上。
      const {
        backgroundColor: _bg, textColor: _tc, activeTextColor: _atc,
        uniqueOpened: _uo, ellipsis: _el, popperClass: _pc, popperOffset: _po,
        closeOnClickOutside: _co, collapseTransition: _ct,
        showTimeout: _st, hideTimeout: _ht, router: _rt,
        ...restAttrs
      } = attrs
      return h('div', {
        ...restAttrs,
        class: ['bui-menu', `is-${props.mode}`, { 'is-collapsed': props.collapse }, attrs.class],
        role: 'menu',
        'data-bui-menu': '1',
      }, slots.default?.())
    }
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
    const parentPath = inject(SUBMENU_PATH, '')
    // 路径由父级一路拼下来：顶层是 `a`，它下面的子菜单是 `a/b`，再往下 `a/b/c`。
    // 横向浮层里每层菜单只认自己前缀下的路径，悬停点亮当前路径，否则收起。
    //
    // `index` 在「系统管理 → 组织权限 → 部门管理」里每层都可能是同一个字符串（如都叫
    // `system`），拼出来的路径会撞车；用组件实例 uid 保证每条子菜单路径唯一。
    const uid = getCurrentInstance()?.uid ?? Math.random()
    const segment = `${props.index}#${uid}`
    const path = parentPath ? `${parentPath}/${segment}` : segment
    provide(SUBMENU_PATH, path)
    const expanded = ref(menu?.opened.value === props.index)
    const title = ref<HTMLButtonElement>()
    const children = ref<HTMLDivElement>()
    const horizontal = () => menu?.mode() === 'horizontal'
    // 横向浮层的展开态由 hoverPath 推导：悬停标题点亮 `a`，一级子菜单「组织权限」悬停
    // 点亮 `a/b`，它的叶子列表跟着这个状态展开。父路径是当前 hoverPath 的前缀，所以进入
    // 子菜单浮层时父级不会收起。
    // hoverPath 可能是「本菜单的某级后代」：悬停到「组织权限」时 hoverPath 变成
    // `系统管理/组织权限`，系统管理作为前缀（父级）必须保持展开，否则一级下拉在
    // 鼠标进入二级条目的瞬间收起，二级跟着没地方挂。
    const hovered = computed(() => {
      const value = menu?.hoverPath.value ?? ''
      return value === path || value.startsWith(`${path}/`)
    })
    const isExpanded = computed(() => (horizontal() ? hovered.value : expanded.value))
    const active = () => {
      const value = menu?.active.value ?? ''
      return value === props.index || value.startsWith(`${props.index}/`) || value.startsWith(`${props.index}:`)
    }
    // 横向浮层定位：第一层（顶栏标题）在标题下方左对齐；嵌套的子菜单浮层贴在其父浮层右侧，
    // 与父级标题水平对齐，形成「横向逐级展开」的级联，而不是叠在父面板正上方。
    // 用一个 Rect 记录定位：`place` 依次读取「父级浮层」的位置，层级之间不会互相等待。
    const place = () => {
      const anchor = title.value
      const panel = children.value
      if (!horizontal() || !anchor || !panel) return
      const rect = anchor.getBoundingClientRect()
      const viewport = document.documentElement.clientWidth
      const nested = Boolean(parentPath)
      if (nested) {
        // 父级浮层 = anchor 最近的祖先 .bui-menu__children
        const parentPanel = anchor.closest('.bui-menu__children') as HTMLElement | null
        const parentRect = parentPanel?.getBoundingClientRect()
        const panelWidth = panel.offsetWidth + 8
        const top = parentRect ? parentRect.top + 4 : rect.top
        const left = parentRect
          ? (parentRect.right + panelWidth <= viewport ? parentRect.right : Math.max(4, parentRect.left - panelWidth))
          : Math.min(rect.left, viewport - panelWidth)
        panel.style.left = `${Math.max(4, left)}px`
        panel.style.top = `${Math.max(4, Math.min(top, window.innerHeight - 8))}px`
        panel.style.bottom = 'auto'
        return
      }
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
    // 纵向菜单的展开来源是 opened：被别人抢走、点菜单项清空、或点击菜单外，这里跟着收起。
    watch(() => menu?.opened.value, (value) => {
      if (horizontal()) return
      const next = value === props.index
      if (next === expanded.value) return
      expanded.value = next
    })
    // 横向浮层：悬停判定放在 document 上（Vue 的 onMouseenter 在这个 div 上不可靠）。
    // 「事件目标距离最近的 .bui-menu__submenu」就是当前悬停的那条菜单子树（标题按钮、
    // 它的子浮层、以及浮层里的每条叶子都在这个根 div 之内）。用 event.target 而不是
    // elementsFromPoint：浮层刚渲染、place() 还没跑的那一帧，fixed 面板仍处在自然
    // 位置，几何命中会把光标下方的面板算成别的子树；事件目标不会。
    const ownerOfTarget = (target: EventTarget | null): HTMLElement | null => {
      if (!(target instanceof Element)) return null
      const el = target.closest('[data-bui-submenu]')
      return el instanceof HTMLElement ? el : null
    }
    const onPointerMove = (event: MouseEvent) => {
      if (!horizontal() || !menu || props.disabled) return
      const ownerPath = ownerOfTarget(event.target)?.dataset.buiSubmenu ?? ''
      if (!ownerPath) return
      menu.hoverPath.value = ownerPath
    }
    const onHoverEnter = () => {
      if (!horizontal() || !menu || props.disabled) return
      menu.hoverPath.value = path
    }
    // 同一套判定：mouseover 兜底，防止 DOM 重排漏事件。
    const onOver = onPointerMove
    const onHoverLeave = () => {}
    // 浮层内容挂载后按标题位置重新摆放；children 只在展开时存在，用 watch 跟着算。
    // 横向浮层用 requestAnimationFrame：nextTick 时面板刚插入、样式还没算，量到的
    // offsetHeight/offsetWidth 是 0，第一层浮层会被贴到屏幕底部（盖住菜单条本身）。
    watch(isExpanded, (open) => {
      if (!open) return
      if (horizontal()) {
        nextTick(() => requestAnimationFrame(() => place()))
      } else {
        nextTick(place)
      }
    })
    const toggle = () => {
      if (props.disabled || !menu) return
      if (horizontal()) {
        const current = menu.hoverPath.value
        const inside = current === path || current.startsWith(`${path}/`)
        menu.hoverPath.value = inside ? parentPath : path
        return
      }
      menu.opened.value = expanded.value ? '' : props.index
    }
    const onOutside = (event: MouseEvent) => {
      const target = event.target instanceof Node ? event.target : null
      if (target && (title.value?.contains(target) || children.value?.contains(target))) return
      if (expanded.value && menu) menu.opened.value = ''
      // 点击浮层里的叶子项时，pointermove 可能还没把 hoverPath 更新到本路径，但菜单项本身
      // 就在本子树里；点击后由菜单 select() 清空 hoverPath，这里不重复清。
      if (horizontal()) {
        const current = menu?.hoverPath.value ?? ''
        if (current !== '' && (current === path || current.startsWith(`${path}/`))) {
          // 点在浮层里的叶子项上：叶子菜单项在 this 子树（children）里，target 检查已经
          // 提前 return 了；能走到这里说明点在浮层外 —— 清掉整条悬停链。
          if (menu) menu.hoverPath.value = ''
        }
      } else if (hovered.value && menu) menu.hoverPath.value = ''
    }
    onMounted(() => {
      document.addEventListener('click', onOutside, true)
      if (horizontal()) {
        document.addEventListener('mousemove', onPointerMove, true)
        document.addEventListener('mouseover', onOver, true)
      }
      if (expanded.value) place()
      // 横向浮层：点击子菜单标题时 toggle 会处理，这里兜底「点菜单外收起」。
      if (isExpanded.value) nextTick(place)
    })
    onBeforeUnmount(() => {
      document.removeEventListener('click', onOutside, true)
      document.removeEventListener('mousemove', onPointerMove, true)
      document.removeEventListener('mouseover', onOver, true)
    })
    return () => h('div', {
      ...attrs,
      'data-bui-submenu': path,
      class: ['bui-menu__submenu', { 'is-expanded': isExpanded.value, 'is-active': active() }, attrs.class],
      onMouseenter: onHoverEnter,
      onMouseleave: onHoverLeave,
    }, [
      h('button', {
        ref: title,
        type: 'button',
        class: 'bui-menu__item bui-menu__submenu-title',
        disabled: props.disabled || undefined,
        'aria-expanded': String(isExpanded.value),
        onClick: toggle,
      }, [
        h('span', { class: 'bui-menu__icon' }, slots.title?.()),
        isExpanded.value ? h('span', { class: 'bui-menu__chevron' }, '▾') : h('span', { class: 'bui-menu__chevron' }, '▸'),
      ]),
      isExpanded.value ? h('div', { ref: children, class: 'bui-menu__children', role: 'group' }, slots.default?.()) : null,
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
