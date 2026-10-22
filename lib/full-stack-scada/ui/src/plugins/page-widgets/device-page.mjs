// 「图元设备」标准图纸：一个「左树右表」布局图元就是整页。
// 宿主页面在画面不存在时按这份配置创建并保存，避免每次手工重搭；纯数据、不访问网络。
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
          { key: 'deviceStatus', label: '连接状态' }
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
