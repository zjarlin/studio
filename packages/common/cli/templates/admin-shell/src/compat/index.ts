import {
  shallowRef,
  watchEffect,
  type App,
  type DirectiveBinding,
  type ShallowRef,
  type WatchStopHandle
} from 'vue'
import Drawer from '@ui-kit/components/Drawer/index.vue'
import { Auth } from '@ui-kit/components/Auth'
import { ContentWrap } from '@ui-kit/components/ContentWrap'
import { Dialog } from '@ui-kit/components/Dialog'
import { DictTag } from '@ui-kit/components/DictTag'
import { Icon } from '@ui-kit/components/Icon'
import { IconSelect } from '@ui-kit/components/IconSelect'
import { Pagination } from '@ui-kit/components/Pagination'
import { Tooltip } from '@ui-kit/components/Tooltip'
import { configureHostPermission } from '@ui-kit/host'
import { checkPermi, checkRole } from '@/utils/permission'

const updatePermission = (
  element: HTMLElement,
  binding: DirectiveBinding<string[]>,
  check: (values: string[]) => boolean
) => {
  const permitted = Array.isArray(binding.value) && check(binding.value)
  element.hidden = !permitted
  if (!permitted) {
    element.style.setProperty('display', 'none', 'important')
  } else {
    element.style.removeProperty('display')
  }
}

export const installPageHost = (app: App) => {
  const components = {
    Auth,
    ContentWrap,
    Dialog,
    Drawer,
    DictTag,
    Icon,
    IconSelect,
    Pagination,
    Tooltip
  }
  for (const [name, component] of Object.entries(components)) {
    app.component(name, component)
  }
  // `<Auth>` 与 usePermission() 读的是 ui-kit 的权限端口；在这里注入一次，
  // 保证「只挂了 installPageHost 的宿主」也能拿到真实判定（端口默认放行）。
  configureHostPermission({ checkPermi, checkRole })
  // 已弃用：运行期指令只能把 DOM 藏起来，子组件已经 setup/mounted，接口照样会调。
  // 构建期由 demotePermissionDirectives 改写成 v-if；这里保留运行期兜底，
  // 供未接编译期降级的宿主（或 withDirectives 动态 vnode）使用，并在 dev 里提示迁移。
  const warned = new Set<string>()
  for (const [name, check] of Object.entries({ hasPermi: checkPermi, hasRole: checkRole })) {
    const effects = new WeakMap<
      HTMLElement,
      {
        binding: ShallowRef<DirectiveBinding<string[]>>
        stop: WatchStopHandle
      }
    >()
    app.directive<HTMLElement, string[]>(name, {
      beforeMount: (element, binding) => {
        if (import.meta.env.DEV && !warned.has(name)) {
          warned.add(name)
          console.warn(
            `[permission] v-${name} 已弃用：运行期只能隐藏 DOM，组件仍会挂载、接口仍会调用。` +
              '请改用 <Auth permi="..."> / <Auth role="...">，或 v-if="$hasPermi([...])"。'
          )
        }
        const currentBinding = shallowRef(binding)
        // 权限请求与组件渲染独立完成，每个元素单独监听最新权限和指令参数。
        const stop = watchEffect(() => updatePermission(element, currentBinding.value, check), {
          flush: 'sync'
        })
        effects.set(element, { binding: currentBinding, stop })
      },
      updated: (element, binding) => {
        const effect = effects.get(element)
        if (effect) {
          effect.binding.value = binding
        }
      },
      unmounted: (element) => {
        effects.get(element)?.stop()
        effects.delete(element)
      }
    })
  }
}
