import { defineComponent, h, ref, type Component, type ComponentPublicInstance, type Ref } from 'vue'
import Icon from '@zjarlin/ui-icon/Icon.vue'
import {
  ElButton, ElDialog, ElDrawer, ElTooltip, ElBacktop, ElAlert, ElAutocomplete, ElAvatar, ElBreadcrumb,
  ElBreadcrumbItem, ElButtonGroup, ElCard, ElCascader, ElCheckbox, ElCheckboxButton, ElCheckboxGroup,
  ElCol, ElCollapseTransition, ElColorPicker, ElDatePicker, ElDescriptions, ElDescriptionsItem,
  ElDivider, ElDropdown, ElDropdownItem, ElDropdownMenu, ElEmpty, ElForm, ElFormItem, ElIcon,
  ElImageViewer, ElInput, ElInputNumber, ElMenu, ElMenuItem, ElMessage, ElMessageBox, ElNotification,
  ElOption, ElOptionGroup, ElPagination, ElPopconfirm, ElProgress, ElRadio, ElRadioButton, ElRadioGroup,
  ElRate, ElResult, ElRow, ElScrollbar, ElSelect, ElSelectV2, ElSkeleton, ElSkeletonItem, ElSlider,
  ElSplitter, ElSplitterPanel, ElSubMenu, ElSwitch, ElTabPane, ElTable, ElTableColumn, ElTabs, ElTag,
  ElText, ElTimePicker, ElTimeSelect, ElTransfer, ElTree, ElTreeSelect, ElUpload, ElSpace, ElLink,
  ElSegmented, ElCollapse, ElCollapseItem, ElImage, ElAutoResizer, ElTableV2, ElSteps, ElStep,
  ElPopover, ElLoading, type Placement,
} from 'element-plus'
import type {
  UiLoadingOptions,
  UiLoadingService,
  UiMessageBoxService,
  UiMessageService,
  UiNotificationService,
  UiSkin,
  UiSkinRegistry,
} from '@zjarlin/ui-overlay/ui-skin'

const iconCache = new Map<string, Component>()

function iconComponent(name: string): Component {
  const cached = iconCache.get(name)
  if (cached) {
    return cached
  }
  const component = defineComponent({
    name: 'ElementPlusIcon',
    inheritAttrs: false,
    setup(_, { attrs }) {
      return () => h(Icon, { ...attrs, icon: name })
    },
  })
  iconCache.set(name, component)
  return component
}

/** 外观或行为上以「图标名」字符串表达的 Element Plus prop。 */
const iconPropNames: Record<string, true> = {
  icon: true,
  iconLeft: true,
  iconRight: true,
  prefixIcon: true,
  suffixIcon: true,
  clearIcon: true,
  loadingIcon: true,
  activeIcon: true,
  inactiveIcon: true,
  iconOther: true,
  iconSelected: true,
  currentIcon: true,
  checkedIcon: true,
  uncheckedIcon: true,
  indeterminateIcon: true,
}

/**
 * 无头层传入的 `:#icon` 插槽承载图标名（`ep:plus` 等），Element Plus 期望的是组件。
 * 用 `iconComponent` 包一层，让所有控件的插槽图标和字符串 prop 走同一条渲染路径。
 */
function wrapIconSlot(slot: unknown): unknown {
  if (typeof slot !== 'function') return slot
  return (slotProps: Record<string, unknown>) => {
    const icon = slotProps?.icon
    if (typeof icon !== 'string') return slot(slotProps)
    return h(iconComponent(icon))
  }
}

/**
 * 控件的 `#icon` 插槽在无头层传入的是图标名（`ep:plus` 等），元素加插件（DropdownItem、
 * Button、MenuItem…）直接渲染它；Element Plus 那侧期望的是组件，这里换成 `iconComponent`。
 */
function slotIconName(slots: Record<string, unknown>): Record<string, unknown> {
  if (!('icon' in slots)) return slots
  return { ...slots, icon: wrapIconSlot(slots.icon) }
}

function normalizeIconAttrs(attrs: Record<string, unknown>): Record<string, unknown> {
  const normalized = { ...attrs }
  for (const key of Object.keys(normalized)) {
    if (key.startsWith('on') || key.startsWith('_') || key.startsWith('v-')) continue
    const value = normalized[key]
    if (typeof value === 'string' && iconPropNames[key]) {
      normalized[key] = iconComponent(value)
    }
  }
  const pairs = [
    ['prefix-icon', 'prefixIcon'],
    ['suffix-icon', 'suffixIcon'],
    ['clear-icon', 'clearIcon'],
  ] as const
  for (const [source, target] of pairs) {
    const value = normalized[source]
    if (typeof value === 'string' && iconPropNames[target]) {
      normalized[target] = iconComponent(value)
      delete normalized[source]
    }
  }
  return normalized
}

function exposeSurface(surface: Ref<ComponentPublicInstance | undefined>) {
  return new Proxy({} as Record<string, (...args: any[]) => any>, {
    get(_target, key) {
      if (typeof key !== 'string') return undefined
      if (key === '$el') return surface.value?.$el
      const source = surface.value as unknown as Record<string, unknown> | undefined
      const value = source?.[key]
      return typeof value === 'function' ? value.bind(source) : value
    },
  })
}

function adaptElement(component: Component): Component {
  return defineComponent({
    name: 'ElementPlusAdapter',
    inheritAttrs: false,
    setup(_, { attrs, slots, expose }) {
      const surface = ref<ComponentPublicInstance>()
      expose(exposeSurface(surface))
      return () => h(component, { ...normalizeIconAttrs(attrs), ref: surface }, slotIconName(slots))
    },
  })
}

/**
 * Element Plus 皮肤：无头组件只把共享 props 交给它，皮肤私有参数由适配层补齐。
 *
 * `UiDialog` 统一传 `append-to`（默认 `body`），而 Element Plus 的历史接口使用 `append-to-body`；
 * 这里在适配层转回它自己的参数，避免把组件库差异泄漏到无头契约。
 */
const ElementPlusDialog = defineComponent({
  name: 'ElementPlusDialog',
  inheritAttrs: false,
  props: {
    appendToBody: { type: Boolean, default: true },
    appendTo: { type: [String, Object], default: undefined },
  },
  setup(props, { attrs, slots }) {
    return () => h(
      ElDialog,
      {
        ...attrs,
        appendToBody: props.appendToBody || props.appendTo === undefined || props.appendTo === 'body',
      },
      slots,
    )
  },
})

/** 知识提示入口统一走 hover/focus，允许键盘关闭；这些 Element Plus 交互细节只留在适配器里。 */
const ElementPlusTooltip = defineComponent({
  name: 'ElementPlusTooltip',
  inheritAttrs: false,
  props: {
    content: { type: String, default: '' },
    placement: { type: String, default: 'top' },
    disabled: { type: Boolean, default: false },
  },
  setup(props, { attrs, slots, expose }) {
    const tooltip = ref<InstanceType<typeof ElTooltip>>()
    expose({
      onOpen: () => tooltip.value?.onOpen(),
      hide: () => tooltip.value?.hide(),
    })
    return () => h(
      ElTooltip,
      {
        ...attrs,
        ref: tooltip,
        content: props.content,
        placement: props.placement as Placement,
        disabled: props.disabled,
        effect: 'light',
        trigger: ['hover', 'focus'],
        triggerKeys: [],
        popperStyle: { maxWidth: 'min(320px, 90vw)', overflowWrap: 'anywhere', lineHeight: '1.6' },
      },
      slots,
    )
  },
})

/**
 * 无头 `v-loading` → Element Plus 的整元素遮罩（`ElLoading.service`）。
 * 入参文案/底色原样转过去；`show` 返回的卸载函数就是实例的 `close()`。
 */
const elementPlusLoading: UiLoadingService = {
  show(target: HTMLElement, options?: UiLoadingOptions): () => void {
    const instance = ElLoading.service({
      target,
      text: options?.text || undefined,
      background: options?.background || undefined,
      lock: true,
    })
    return () => instance.close()
  },
}

export const elementPlusSkin: UiSkin = {
  name: 'element-plus',
  label: 'Element Plus',
  order: 100,
  components: {
    Button: adaptElement(ElButton),
    Dialog: ElementPlusDialog,
    Drawer: adaptElement(ElDrawer),
    Tooltip: ElementPlusTooltip,
    Backtop: adaptElement(ElBacktop),
    Alert: adaptElement(ElAlert),
    Autocomplete: adaptElement(ElAutocomplete),
    Avatar: adaptElement(ElAvatar),
    Breadcrumb: adaptElement(ElBreadcrumb),
    BreadcrumbItem: adaptElement(ElBreadcrumbItem),
    ButtonGroup: adaptElement(ElButtonGroup),
    Card: adaptElement(ElCard),
    Cascader: adaptElement(ElCascader),
    Checkbox: adaptElement(ElCheckbox),
    CheckboxButton: adaptElement(ElCheckboxButton),
    CheckboxGroup: adaptElement(ElCheckboxGroup),
    Col: adaptElement(ElCol),
    CollapseTransition: adaptElement(ElCollapseTransition),
    ColorPicker: adaptElement(ElColorPicker),
    DatePicker: adaptElement(ElDatePicker),
    Descriptions: adaptElement(ElDescriptions),
    DescriptionsItem: adaptElement(ElDescriptionsItem),
    Divider: adaptElement(ElDivider),
    Dropdown: adaptElement(ElDropdown),
    DropdownItem: adaptElement(ElDropdownItem),
    DropdownMenu: adaptElement(ElDropdownMenu),
    Empty: adaptElement(ElEmpty),
    Form: adaptElement(ElForm),
    FormItem: adaptElement(ElFormItem),
    Icon: adaptElement(ElIcon),
    ImageViewer: adaptElement(ElImageViewer),
    Input: adaptElement(ElInput),
    InputNumber: adaptElement(ElInputNumber),
    Menu: adaptElement(ElMenu),
    MenuItem: adaptElement(ElMenuItem),
    Option: adaptElement(ElOption),
    OptionGroup: adaptElement(ElOptionGroup),
    Popconfirm: adaptElement(ElPopconfirm),
    Pagination: adaptElement(ElPagination),
    Progress: adaptElement(ElProgress),
    Radio: adaptElement(ElRadio),
    RadioButton: adaptElement(ElRadioButton),
    RadioGroup: adaptElement(ElRadioGroup),
    Rate: adaptElement(ElRate),
    Result: adaptElement(ElResult),
    Row: adaptElement(ElRow),
    Scrollbar: adaptElement(ElScrollbar),
    Select: adaptElement(ElSelect),
    SelectV2: adaptElement(ElSelectV2),
    Link: adaptElement(ElLink),
    Space: adaptElement(ElSpace),
    Segmented: adaptElement(ElSegmented),
    Collapse: adaptElement(ElCollapse),
    CollapseItem: adaptElement(ElCollapseItem),
    Image: adaptElement(ElImage),
    AutoResizer: adaptElement(ElAutoResizer),
    TableV2: adaptElement(ElTableV2),
    Skeleton: adaptElement(ElSkeleton),
    SkeletonItem: adaptElement(ElSkeletonItem),
    Slider: adaptElement(ElSlider),
    Splitter: adaptElement(ElSplitter),
    SplitterPanel: adaptElement(ElSplitterPanel),
    SubMenu: adaptElement(ElSubMenu),
    Switch: adaptElement(ElSwitch),
    TabPane: adaptElement(ElTabPane),
    Table: adaptElement(ElTable),
    TableColumn: adaptElement(ElTableColumn),
    Tabs: adaptElement(ElTabs),
    Tag: adaptElement(ElTag),
    Text: adaptElement(ElText),
    TimePicker: adaptElement(ElTimePicker),
    TimeSelect: adaptElement(ElTimeSelect),
    Transfer: adaptElement(ElTransfer),
    Tree: adaptElement(ElTree),
    TreeSelect: adaptElement(ElTreeSelect),
    Upload: adaptElement(ElUpload),
    Steps: adaptElement(ElSteps),
    Step: adaptElement(ElStep),
    Popover: adaptElement(ElPopover),
  },  services: {
    Message: ElMessage as unknown as UiMessageService,
    MessageBox: ElMessageBox as unknown as UiMessageBoxService,
    Notification: ElNotification as unknown as UiNotificationService,
    Loading: elementPlusLoading,
  },
}

export function registerElementPlusSkin(registry: UiSkinRegistry): () => void {
  return registry.register(elementPlusSkin)
}
