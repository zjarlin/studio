// 「图元设备」标准图纸：一个「左树右表」布局图元就是整页。
// 宿主的 page-widget-test/device 页面在画面不存在时按这份配置创建并保存；纯数据、不访问网络。
// 列与状态选项复用 studio 内的控件默认定义，避免同一份中文映射在两处漂移。
import {
  DEVICE_CONNECTION_OPTIONS,
  DEVICE_STATUS_OPTIONS
} from '../plugins/page-widgets/page-widgets.mjs'

export const PAGE_WIDGET_DEVICE_VIEW_NAME = '图元设备'

export const PAGE_WIDGET_DEVICE_SCENE = {
  version: 1,
  width: 1440,
  height: 900,
  nodes: [
    {
      id: 'layout-page-device',
      symbol: 'page-split-layout',
      label: PAGE_WIDGET_DEVICE_VIEW_NAME,
      x: 20,
      y: 20,
      scale: 1,
      rotation: 0,
      state: 'idle',
      config: {
        title: '设备列表',
        mainTitle: '设备列表',
        leftTitle: '产品',
        // 产品计数与当前项目实际设备归属不一致时会把用户引向空列表，图元设备页先不显示计数。
        showCount: false,
        leftWidth: 260,
        source: 'device',
        queryFields: [
          { key: 'deviceName', label: '设备名称', placeholder: '请输入设备名称' },
          { key: 'serialNumber', label: '设备序列号', placeholder: '请输入设备序列号' }
        ],
        columns: [
          { key: 'name', label: '设备名称' },
          { key: 'deviceKey', label: '设备唯一标识' },
          { key: 'product.name', label: '所属产品' },
          { key: 'deviceStatus', label: '连接状态', options: DEVICE_CONNECTION_OPTIONS },
          { key: 'status', label: '设备状态', options: DEVICE_STATUS_OPTIONS }
        ],
        actions: [
          { action: 'edit', label: '编辑' },
          { action: 'delete', label: '删除' }
        ]
      }
    }
  ],
  shapes: [],
  connections: []
}
