import type { CanvasPlugin } from '../../../../common/canvas-kernel/src/plugin/types.d.mts'
import { PROCESS_INSTRUMENTS_PLUGIN } from '../plugins/process-instruments'
import { PAGE_WIDGETS_PLUGIN } from '../plugins/page-widgets'
import { ALARM_DASHBOARD_PLUGIN } from '../plugins/alarm-dashboard/index.mjs'
import { FORM_WIDGETS_PLUGIN } from '../plugins/form-widgets'
import { COMPOSITE_WIDGETS_PLUGIN } from '../plugins/composite-widgets/index.mjs'
import { CONTROL_WIDGETS_PLUGIN } from '../plugins/control-widgets/index.mjs'
import { INPUT_WIDGETS_PLUGIN } from '../plugins/input-widgets/index.mjs'

// 自定义 SCADA 图元插件的生产装配清单；新增插件后在此导入并加入数组。
export const SCADA_SYMBOL_PLUGINS: CanvasPlugin[] = [
  PROCESS_INSTRUMENTS_PLUGIN,
  PAGE_WIDGETS_PLUGIN,
  ALARM_DASHBOARD_PLUGIN,
  FORM_WIDGETS_PLUGIN,
  COMPOSITE_WIDGETS_PLUGIN,
  CONTROL_WIDGETS_PLUGIN,
  INPUT_WIDGETS_PLUGIN
]
