/** 驾驶舱词条；键前缀统一 `cockpit.`，与其它包的键集不重叠。 */
export const messages: Record<string, string> = {
  'cockpit.title': '驾驶舱',
  'cockpit.settingsTitle': '驾驶舱设置',
  'cockpit.settingsDescription': '选择进入系统后首先展示的画面。',
  'cockpit.current': '当前驾驶舱',
  'cockpit.none': '尚未选择驾驶舱',
  'cockpit.noneHint': '在下方选择一份画面，或在画面工作台把某份画面设为驾驶舱。',
  'cockpit.reset': '恢复默认',
  'cockpit.resetting': '已恢复默认驾驶舱',
  'cockpit.selected': '已将「{title}」设为驾驶舱',
  'cockpit.loading': '正在读取可选的画面',
  'cockpit.loadFailed': '无法读取可选的画面：{reason}',
  'cockpit.empty': '当前没有可选的画面',
  'cockpit.noCanvas': '没有安装驾驶舱呈现器',
  'cockpit.noCanvasHint': '在插件市场安装「驾驶舱」后即可展示首屏大屏。',
  'cockpit.missingCanvas': '驾驶舱呈现器「{kind}」未安装，已回落到默认画面',
  'cockpit.reload': '刷新画面列表',
  'cockpit.renderer': '呈现器'
}
