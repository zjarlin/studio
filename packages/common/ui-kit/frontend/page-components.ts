import type { App } from 'vue'
import Drawer from '@ui-kit/components/Drawer/Drawer.vue'
import Auth from '@ui-kit/components/Auth/Auth.vue'
import ContentWrap from '@ui-kit/components/ContentWrap/ContentWrap.vue'
import Dialog from '@ui-kit/components/Dialog/Dialog.vue'
import DictTag from '@ui-kit/components/DictTag/DictTag.vue'
import { Icon } from '@ui-kit/components/Icon'
import IconSelect from '@ui-kit/components/IconSelect/IconSelect.vue'
import Pagination from '@ui-kit/components/Pagination/Pagination.vue'
import Tooltip from '@ui-kit/components/Tooltip/Tooltip.vue'
import { configureHostComponents } from './host/components.ts'

export function installPageComponents(app: App) {
  for (const [name, component] of Object.entries({
    Auth,
    ContentWrap,
    Dialog,
    Drawer,
    DictTag,
    Icon,
    IconSelect,
    Pagination,
    Tooltip
  })) {
    app.component(name, component)
  }
  return configureHostComponents({ Icon, DictTag })
}
