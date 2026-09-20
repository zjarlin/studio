import type { App, DirectiveBinding } from 'vue'
import ContentWrap from '@/components/ContentWrap.vue'
import Dialog from '@/components/Dialog.vue'
import DictTag from '@/components/DictTag/src/DictTag.vue'
import { Icon } from '@/components/Icon'
import IconSelect from '@/components/IconSelect.vue'
import Pagination from '@/components/Pagination.vue'
import Tooltip from '@/components/Tooltip.vue'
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
  const components = { ContentWrap, Dialog, DictTag, Icon, IconSelect, Pagination, Tooltip }
  for (const [name, component] of Object.entries(components)) {
    app.component(name, component)
  }
  for (const [name, check] of Object.entries({ hasPermi: checkPermi, hasRole: checkRole })) {
    app.directive(name, {
      beforeMount: (element, binding) => updatePermission(element, binding, check),
      updated: (element, binding) => updatePermission(element, binding, check)
    })
  }
}
