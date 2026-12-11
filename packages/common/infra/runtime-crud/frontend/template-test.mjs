/**
 * 「测试发送」按钮的纯函数：从资源元数据读声明、从模板行提取参数名。
 *
 * 单独一个 .mjs 是为了能用 `node --test` 直测，不必拉起 Vue；页面只负责弹窗与请求。
 * `option.testSend` 是通用声明，任何资源都能写，不绑定某个具体表名或业务包。
 */

/**
 * 读 `option.testSend`。
 *
 * 形状：`{ "channel": 1|2|3, "recipientLabel": "手机号", "recipientPlaceholder": "..." }`。
 * channel 必须落在 1/2/3，其它值当没配（不显示按钮），免得后端收到非法渠道。
 */
export function testSendOf(metadata) {
  const value = metadata?.option?.testSend
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) return null
  const channel = Number(value.channel)
  if (channel !== 1 && channel !== 2 && channel !== 3) return null
  return {
    channel,
    recipientLabel: typeof value.recipientLabel === 'string' && value.recipientLabel.length > 0
      ? value.recipientLabel : '收件人',
    recipientPlaceholder: typeof value.recipientPlaceholder === 'string' ? value.recipientPlaceholder : '',
  }
}

/**
 * 从模板行提取参数名：**正文占位符是唯一真源**，`params` 列只在正文没有
 * 占位符时兜底。
 *
 * 发送端 `renderNotifyTemplate()` 只替换正文里实际出现的 `{{x}}` / `${x}` /
 * `{x}`，多传的参数名不会产生任何效果。而 `params` 列早先是列表/编辑弹窗里
 * 手工维护的字段（现在两处都已隐藏，见 V20270114），改正文后它必然过期 ——
 * 若再从它取名字，测试弹窗就会一直留着正文里早已删掉的旧参数输入框。
 * 因此这里照抄渲染端的字符集，让弹窗里的输入框恰好对应一个会被替换的占位符。
 *
 * 兜底场景：只用服务商模板编号、正文为空的短信模板，仍需 param 输入框。
 * `params` 列在库里可能是 JSON 数组（芋道口径 `["code"]`）、对象，或前端
 * 装载后的 JSON 字符串。
 */
export function templateParamsOf(row) {
  const names = []
  const add = (key) => {
    if (typeof key === 'string' && key.length > 0 && !names.includes(key)) names.push(key)
  }
  const content = typeof row?.content === 'string' ? row.content : ''
  const pattern = /\{\{([A-Za-z0-9_.-]+)\}\}|\$\{([A-Za-z0-9_.-]+)\}|\{([A-Za-z0-9_.-]+)\}/g
  for (const match of content.matchAll(pattern)) add(match[1] ?? match[2] ?? match[3])
  if (names.length === 0) {
    let params = row?.params
    if (typeof params === 'string') {
      try {
        params = JSON.parse(params)
      } catch {
        params = []
      }
    }
    if (Array.isArray(params)) {
      for (const item of params) {
        if (typeof item === 'string') add(item)
        else if (item !== null && typeof item === 'object') add(item.key ?? item.name ?? item.prop)
      }
    } else if (params !== null && typeof params === 'object') {
      for (const key of Object.keys(params)) add(key)
    }
  }
  return names
}

/**
 * 告警模板示例值：只给本次模板里实际出现的参数填值，未知参数给可读占位。
 *
 * 与 A 方案一致：`alarmContent` 是权威写法（规则消息模板的渲染结果），
 * `deviceName` / `rootObjectName` 等是存量模板的兼容别名，示例值都给出，
 * 这样用户点一下就能看到「告警正文 + 信封」两层拼起来的真实效果。
 */
const ALARM_EXAMPLES = {
  alarmContent: '1号泵温度超过阈值 85℃，请尽快处理',
  content: '1号泵温度超过阈值 85℃，请尽快处理',
  deviceName: '1号泵',
  rootObjectName: '1号泵',
  deviceId: '1000000000000000001',
  rootObjectId: '1000000000000000001',
  ruleCode: 'rule_temperature_high',
  ruleName: '高温告警规则',
  eventId: 'alarm-20261209-0001',
  level: '3',
}
const ALARM_PARAM_KEYS = new Set(Object.keys(ALARM_EXAMPLES))

/** 模板参数里是否出现告警变量；命中才显示「填入示例告警」与两层权威源提示。 */
export function isAlarmTemplateParams(params) {
  return Array.isArray(params) && params.some((key) => ALARM_PARAM_KEYS.has(key))
}

/** 按参数名生成示例值；未知名给 `示例<参数名>`，保证渲染后一眼能看出缺哪个。 */
export function exampleValuesOf(params) {
  const values = {}
  if (!Array.isArray(params)) return values
  for (const key of params) {
    if (typeof key !== 'string' || key.length === 0) continue
    values[key] = ALARM_EXAMPLES[key] ?? `示例${key}`
  }
  return values
}
