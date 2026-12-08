/**
 * 页面文案字典。
 *
 * 页面不引入 `vue-i18n`（那会把「任意 Vue 项目」变成「必须装 i18n」），但也不能把中文
 * 硬编码成唯一答案 —— 英文项目、或者同一个项目里不同租户要不同叫法时，都要能改。
 *
 * 用法：
 * ```ts
 * createIotData({ polling: '/x', texts: { title: 'Telemetry', search: 'Search' } })
 * ```
 *
 * - 只传想改的键，其余走 {@link DEFAULT_IOT_DATA_TEXTS}（中文，与本库历史行为一致）；
 * - 带参数的文案是函数（`total(n)` / `pageSizeText(n)`），可以自己拼单位、单复数、千分位；
 * - 要给整套语言（例如英文）就整体覆盖，不必逐键对。
 */
export interface IotDataTexts {
  readonly title: string
  readonly statusDisabled: string
  readonly statusLive: string
  readonly statusHistory: string
  readonly total: (total: number) => string
  readonly worker: (label: string) => string
  readonly refresh: string
  readonly refreshing: string
  readonly deviceId: string
  readonly deviceIdPlaceholder: string
  readonly attributeKey: string
  readonly attributeKeyPlaceholder: string
  readonly search: string
  readonly reset: string
  readonly rowNo: string
  readonly value: string
  readonly description: string
  readonly collectedAt: string
  readonly actions: string
  readonly view: string
  readonly loading: string
  readonly emptyFiltered: string
  readonly empty: string
  readonly clearFilter: string
  readonly pageSizeText: (size: number) => string
  readonly previous: string
  readonly next: string
  readonly dialogTitle: string
  readonly dialogAriaLabel: string
  readonly close: string
  readonly recordId: string
  // 采集器状态文案
  readonly workerConnecting: string
  readonly workerRetrying: string
  readonly workerStopped: string
  readonly workerFailed: string
  readonly workerHistory: string
  readonly workerLive: string
}

export const DEFAULT_IOT_DATA_TEXTS: IotDataTexts = {
  title: '设备遥测数据',
  statusDisabled: '遥测服务未启用',
  statusLive: '实时采集已连接',
  statusHistory: '历史查询',
  total: (total) => `共 ${total} 条`,
  worker: (label) => `采集器：${label}`,
  refresh: '刷新',
  refreshing: '刷新中…',
  deviceId: '设备编号',
  deviceIdPlaceholder: '请输入设备编号',
  attributeKey: '属性标识',
  attributeKeyPlaceholder: '请输入属性标识',
  search: '查询',
  reset: '重置',
  rowNo: '行号',
  value: '属性值',
  description: '说明',
  collectedAt: '采集时间',
  actions: '操作',
  view: '查看',
  loading: '加载中…',
  emptyFiltered: '没有符合筛选条件的遥测数据',
  empty: '还没有采集到设备遥测数据',
  clearFilter: '清空筛选条件',
  pageSizeText: (size) => `${size} 条/页`,
  previous: '上一页',
  next: '下一页',
  dialogTitle: '查看设备遥测数据',
  dialogAriaLabel: '设备遥测数据详情',
  close: '关闭',
  recordId: '记录编号',
  workerConnecting: '连接中',
  workerRetrying: '重试中',
  workerStopped: '已停止',
  workerFailed: '已失败',
  workerHistory: '仅历史',
  workerLive: '运行中'
}

/** 合并用户覆盖项；不改变默认对象，便于多次调用互不影响。 */
export function resolveIotDataTexts(overrides?: Partial<IotDataTexts>): IotDataTexts {
  return overrides ? { ...DEFAULT_IOT_DATA_TEXTS, ...overrides } : DEFAULT_IOT_DATA_TEXTS
}
