/** 默认中文词条；宿主可合并进自己的 i18n，也可用 createTranslator 直接消费。 */
export const defaultMessages: Record<string, string> = {
  "axiosConfig.title": "请求配置",
  "axiosConfig.description":
    "配置请求路径、请求头与请求参数，保存后可随时点击按钮发起请求。",
  "axiosConfig.notice":
    "配置仅保存在当前浏览器；请求通过应用 API 前缀发送，并自动携带当前登录令牌。",
  "axiosConfig.list.title": "已保存的配置",
  "axiosConfig.list.empty":
    "还没有保存的配置，填写右侧表单后点击「保存配置」。",
  "axiosConfig.list.delete": "删除",
  "axiosConfig.form.title": "请求信息",
  "axiosConfig.form.name": "配置名称",
  "axiosConfig.form.namePlaceholder": "例如：用户列表",
  "axiosConfig.form.method": "请求方法",
  "axiosConfig.form.url": "请求路径",
  "axiosConfig.form.urlPlaceholder": "例如：/system/user/page",
  "axiosConfig.form.headers": "请求头",
  "axiosConfig.form.params": "Query 参数",
  "axiosConfig.form.body": "JSON 请求体",
  "axiosConfig.form.bodyPlaceholder": '{"pageNo":1,"pageSize":10}',
  "axiosConfig.form.keyPlaceholder": "名称",
  "axiosConfig.form.valuePlaceholder": "值",
  "axiosConfig.form.noHeaders": "未添加请求头",
  "axiosConfig.form.noParams": "未添加 Query 参数",
  "axiosConfig.form.add": "添加一行",
  "axiosConfig.form.remove": "移除",
  "axiosConfig.form.hint":
    "路径相对 API 前缀；GET 不发送请求体；JSON 请求体会自动使用 Content-Type: application/json。",
  "axiosConfig.action.new": "新建",
  "axiosConfig.action.save": "保存配置",
  "axiosConfig.action.send": "发送请求",
  "axiosConfig.confirm.title": "删除配置",
  "axiosConfig.confirm.message": "确定删除这条请求配置？此操作无法撤销。",
  "axiosConfig.confirm.confirm": "确认删除",
  "axiosConfig.confirm.cancel": "取消",
  "axiosConfig.feedback.saved": "配置已保存到当前浏览器",
  "axiosConfig.feedback.deleted": "配置已删除",
  "axiosConfig.result.title": "响应结果",
  "axiosConfig.result.empty":
    "点击「发送请求」后，这里会显示耗时、状态和响应内容。",
  "axiosConfig.result.success": "请求成功",
  "axiosConfig.result.failed": "请求失败",
  "axiosConfig.result.businessCode": "业务码",
  "axiosConfig.errors.formInvalid": "表单数据不完整",
  "axiosConfig.errors.nameRequired": "请输入 1–60 字的配置名称",
  "axiosConfig.errors.nameDuplicate": "配置名称已存在，请换一个名称",
  "axiosConfig.errors.methodInvalid": "不支持的请求方法",
  "axiosConfig.errors.urlInvalid":
    "请输入以 / 开头的相对路径，且不包含空格、查询串或 ..",
  "axiosConfig.errors.headerInvalid": "请求头名称不合法、重复或包含换行符",
  "axiosConfig.errors.paramInvalid": "Query 参数名称为空、重复或包含换行符",
  "axiosConfig.errors.bodyNotAllowed": "GET 请求不能带请求体",
  "axiosConfig.errors.bodyInvalid": "请求体必须是合法的 JSON",
  "axiosConfig.errors.notFound": "要操作的配置不存在",
  "axiosConfig.errors.storageInvalid":
    "本地保存的数据已损坏，请清除浏览器存储后重试",
  "axiosConfig.errors.storageWrite": "写入浏览器存储失败",
  "axiosConfig.errors.operationFailed": "操作失败，请重试",
};

/** 没有自建 i18n 的宿主可用默认词条直接生成翻译函数。 */
export const createTranslator =
  (messages: Record<string, string>) =>
  (key: string): string =>
    messages[key] ?? key;
