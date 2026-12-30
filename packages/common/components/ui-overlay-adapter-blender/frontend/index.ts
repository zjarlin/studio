import { defineComponent, h, ref, useAttrs, useSlots, type Component, type ComponentPublicInstance } from 'vue'
import Icon from '@zjarlin/ui-icon/Icon.vue'
import * as Bui from './components'
import { message as messageService, messageBox as messageBoxService, notification as notificationService } from './message'
import defaultStylesCss from './styles.css?raw'
import type {
  UiLoadingOptions,
  UiLoadingService,
  UiMessageBoxService,
  UiMessageService,
  UiNotificationService,
  UiSkin,
  UiSkinRegistry,
} from '@zjarlin/ui-overlay/ui-skin'

export const blenderStylesCss = defaultStylesCss

const iconCache = new Map<string, Component>()

function iconComponent(name: string): Component {
  const cached = iconCache.get(name)
  if (cached) {
    return cached
  }
  const component = defineComponent({
    name: 'BlenderIcon',
    inheritAttrs: false,
    setup(_, { attrs }) {
      return () => h(Icon, { ...attrs, icon: name })
    },
  })
  iconCache.set(name, component)
  return component
}

function normalizeIconAttrs(attrs: Record<string, unknown>): Record<string, unknown> {
  const normalized = { ...attrs }
  for (const [source, target] of [
    ['icon', 'icon'],
    ['prefixIcon', 'prefixIcon'],
    ['prefix-icon', 'prefixIcon'],
    ['suffixIcon', 'suffixIcon'],
    ['suffix-icon', 'suffixIcon'],
    ['clearIcon', 'clearIcon'],
    ['clear-icon', 'clearIcon'],
    ['iconLeft', 'iconLeft'],
    ['icon-left', 'iconLeft'],
    ['iconRight', 'iconRight'],
    ['icon-right', 'iconRight'],
    ['loadingIcon', 'loadingIcon'],
    ['loading-icon', 'loadingIcon'],
    ['activeIcon', 'activeIcon'],
    ['active-icon', 'activeIcon'],
    ['inactiveIcon', 'inactiveIcon'],
    ['inactive-icon', 'inactiveIcon'],
  ] as const) {
    if (typeof normalized[source] === 'string') {
      normalized[target] = iconComponent(normalized[source])
      if (source !== target) {
        delete normalized[source]
      }
    }
  }
  return normalized
}

function adaptBui(component: Component): Component {
  // 适配器把无头组件传进来的 props 与 attrs 一起交给 BUI 组件：
  // 无头层的显式 props（如 UiFormItem 的 tag/showTag）不能丢，attrs 里的皮肤扩展属性还要保留。
  return defineComponent({
    name: 'BlenderAdapter',
    inheritAttrs: false,
    props: [],
    setup(_props, { attrs, slots, expose }) {
      const surface = ref<ComponentPublicInstance>()
      expose(new Proxy({} as Record<string, (...args: any[]) => any>, {
        get(_target, key) {
          if (typeof key !== 'string') {
            return undefined
          }
          if (key === '$el') {
            return surface.value?.$el
          }
          const source = surface.value as unknown as Record<string, unknown> | undefined
          const value = source?.[key]
          return typeof value === 'function' ? value.bind(source) : value
        },
      }))
      // 关键：无头组件把 props 经 $attrs 传进来（UiFormItem 的 tag / tagType / showTag）。
      // 适配器自己没声明这些 props，所以它们只出现在 attrs 里；这里必须原样透传 attrs（不能只传 props）。
      return () => h(component, { ...normalizeIconAttrs(attrs), ref: surface }, slots)
    },
  })
}

const LOADING_ATTRIBUTE = 'data-bui-loading'

/**
 * 无头 `v-loading` → BUI 遮罩（`.bui-loading-mask`，样式在本适配器的 styles.css）。
 * 文案进 `aria-label`，底色覆盖内联 `background`（`transparent` 走 `.is-transparent`）。
 */
const blenderLoading: UiLoadingService = {
  show(target: HTMLElement, options?: UiLoadingOptions): () => void {
    target.style.position ||= 'relative'
    const mask = document.createElement('div')
    mask.className = 'bui-loading-mask'
    mask.setAttribute(LOADING_ATTRIBUTE, '')
    mask.setAttribute('role', 'status')
    const text = options?.text ?? ''
    const background = options?.background ?? ''
    if (background) {
      mask.style.background = background === 'transparent' ? 'transparent' : background
    }
    if (text) {
      mask.textContent = text
    }
    mask.setAttribute('aria-label', text || '加载中')
    target.appendChild(mask)
    return () => mask.remove()
  },
}

/**
 * Blender/BUI 皮肤：只注册无头组件需要的实现，不向宿主应用注册任何 `El*` 全局别名。
 * 默认只在该皮肤激活期间挂载本包的 BUI 样式，切走时移除，避免不同皮肤样式同时生效。
 * 宿主已静态引入同一份 CSS 时可以传空字符串，关闭注册表侧挂载。
 */
export function createBlenderSkin(stylesCss = blenderStylesCss): UiSkin {
  let styleElement: HTMLStyleElement | undefined
  const installStyles = stylesCss
    ? () => {
        styleElement = document.createElement('style')
        styleElement.dataset.uiSkin = 'blender'
        styleElement.textContent = stylesCss
        document.head.append(styleElement)
        return () => {
          styleElement?.remove()
          styleElement = undefined
        }
      }
    : undefined
  return {
    name: 'blender',
    label: 'Blender',
    order: 200,
    components: {
      Alert: adaptBui(Bui.BuiAlert),
      Autocomplete: adaptBui(Bui.BuiAutocomplete),
      Backtop: adaptBui(Bui.BuiBacktop),
      AutoResizer: adaptBui(Bui.BuiAutoResizer),
      Avatar: adaptBui(Bui.BuiAvatar),
      Breadcrumb: adaptBui(Bui.BuiBreadcrumb),
      BreadcrumbItem: adaptBui(Bui.BuiBreadcrumbItem),
      Button: adaptBui(Bui.BuiButton),
      ButtonGroup: adaptBui(Bui.BuiButtonGroup),
      Card: adaptBui(Bui.BuiCard),
      Cascader: adaptBui(Bui.BuiCascader),
      Checkbox: adaptBui(Bui.BuiCheckbox),
      CheckboxButton: adaptBui(Bui.BuiCheckboxButton),
      CheckboxGroup: adaptBui(Bui.BuiCheckboxGroup),
      Col: adaptBui(Bui.BuiCol),
      CollapseTransition: adaptBui(Bui.BuiCollapseTransition),
      Collapse: adaptBui(Bui.BuiCollapse),
      CollapseItem: adaptBui(Bui.BuiCollapseItem),
      ColorPicker: adaptBui(Bui.BuiColorPicker),
      DatePicker: adaptBui(Bui.BuiDatePicker),
      Descriptions: adaptBui(Bui.BuiDescriptions),
      DescriptionsItem: adaptBui(Bui.BuiDescriptionsItem),
      Dialog: adaptBui(Bui.BuiDialog),
      Divider: adaptBui(Bui.BuiDivider),
      Drawer: adaptBui(Bui.BuiDrawer),
      Dropdown: adaptBui(Bui.BuiDropdown),
      DropdownItem: adaptBui(Bui.BuiDropdownItem),
      DropdownMenu: adaptBui(Bui.BuiDropdownMenu),
      Empty: adaptBui(Bui.BuiEmpty),
      Form: adaptBui(Bui.BuiForm),
      FormItem: adaptBui(Bui.BuiFormItem),
      Icon: adaptBui(Bui.BuiIcon),
      Image: adaptBui(Bui.BuiImage),
      ImageViewer: adaptBui(Bui.BuiImageViewer),
      Link: adaptBui(Bui.BuiLink),
      Menu: adaptBui(Bui.BuiMenu),
      MenuItem: adaptBui(Bui.BuiMenuItem),
      Input: adaptBui(Bui.BuiInput),
      InputNumber: adaptBui(Bui.BuiInputNumber),
      Option: adaptBui(Bui.BuiOption),
      OptionGroup: adaptBui(Bui.BuiOptionGroup),
      Pagination: adaptBui(Bui.BuiPagination),
      Rate: adaptBui(Bui.BuiRate),
      Result: adaptBui(Bui.BuiResult),
      Popconfirm: adaptBui(Bui.BuiPopconfirm),
      Popover: adaptBui(Bui.BuiPopover),
      Progress: adaptBui(Bui.BuiProgress),
      Radio: adaptBui(Bui.BuiRadio),
      RadioButton: adaptBui(Bui.BuiRadioButton),
      RadioGroup: adaptBui(Bui.BuiRadioGroup),
      Row: adaptBui(Bui.BuiRow),
      Scrollbar: adaptBui(Bui.BuiScrollbar),
      Select: adaptBui(Bui.BuiSelect),
      Segmented: adaptBui(Bui.BuiSegmented),
      SelectV2: adaptBui(Bui.BuiSelectV2),
      Skeleton: adaptBui(Bui.BuiSkeleton),
      SkeletonItem: adaptBui(Bui.BuiSkeletonItem),
      Space: adaptBui(Bui.BuiSpace),
      Slider: adaptBui(Bui.BuiSlider),
      Splitter: adaptBui(Bui.BuiSplitter),
      SplitterPanel: adaptBui(Bui.BuiSplitterPanel),
      SubMenu: adaptBui(Bui.BuiSubMenu),
      Step: adaptBui(Bui.BuiStep),
      Steps: adaptBui(Bui.BuiSteps),
      Switch: adaptBui(Bui.BuiSwitch),
      TabPane: adaptBui(Bui.BuiTabPane),
      Table: adaptBui(Bui.BuiTable),
      TableColumn: adaptBui(Bui.BuiTableColumn),
      TableV2: adaptBui(Bui.BuiTableV2),
      Tabs: adaptBui(Bui.BuiTabs),
      Tag: adaptBui(Bui.BuiTag),
      Text: adaptBui(Bui.BuiText),
      TimePicker: adaptBui(Bui.BuiTimeInput),
      TimeSelect: adaptBui(Bui.BuiTimeInput),
      Tooltip: adaptBui(Bui.BuiTooltip),
      Tree: adaptBui(Bui.BuiTree),
      Transfer: adaptBui(Bui.BuiTransfer),
      TreeSelect: adaptBui(Bui.BuiTreeSelect),
      Upload: adaptBui(Bui.BuiUpload),
    },
    services: {
      Message: messageService as unknown as UiMessageService,
      MessageBox: messageBoxService as unknown as UiMessageBoxService,
      Notification: notificationService as unknown as UiNotificationService,
      Loading: blenderLoading,
    },
    ...(installStyles ? { installStyles } : {}),
  }
}

export function registerBlenderSkin(registry: UiSkinRegistry, stylesCss = blenderStylesCss): () => void {
  return registry.register(createBlenderSkin(stylesCss))
}
