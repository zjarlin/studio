import type { App } from 'vue'
import Drawer from '@ui-kit/components/Drawer/index.vue'
import { Auth } from '@ui-kit/components/Auth'
import { ContentWrap } from '@ui-kit/components/ContentWrap'
import { Dialog } from '@ui-kit/components/Dialog'
import { DictTag } from '@ui-kit/components/DictTag'
import { Icon } from '@ui-kit/components/Icon'
import { IconSelect } from '@ui-kit/components/IconSelect'
import { Pagination } from '@ui-kit/components/Pagination'
import { Tooltip } from '@ui-kit/components/Tooltip'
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
