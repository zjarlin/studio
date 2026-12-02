// 扁平词条表：整串键（`'settings.title'`）→ 译文。
// 不 import 任何运行时代码：这张表会被 Node 侧单测与独立预览直接读。
export const messages: Record<string, string> = {
  'menuMetadata.restoreDefaults': '恢复源码默认值',
  'action.create': '新增',
  'action.update': '修改',
  'action.detail': '详情',
  'common.createSuccess': '新增成功',
  'common.updateSuccess': '修改成功',
  'common.delSuccess': '删除成功',
  // 下面三条曾只写在旧壳语言包里、迁进 studio 时漏掉：调用点在 profile 的保存按钮、
  // 组态连接列表的「状态」列、OAuth2 令牌的强制退出成功提示。漏了不会报错，
  // 只是那三处直接显示 `common.save` / `common.status` / `common.success`。
  'common.save': '保存',
  'common.status': '状态',
  'common.success': '操作成功',
  'common.reminder': '提示',
  'common.confirmTitle': '确认操作',
  'common.ok': '确定',
  'common.cancel': '取消',
  'common.delMessage': '确定删除所选记录吗？',
  'common.exportMessage': '确定导出查询结果吗？',
  'pageHost.selectIcon': '搜索或选择图标',
  'pageHost.fullscreen': '切换全屏',
  'pageHost.help': '说明',

  // ---- 组件通用词条 ----
  // ui-kit 的组件（Form / Search / Error / Cropper / UploadFile / useTable）
  // 直接 `t('common.xxx')` 取词。这些键在「应用壳迁进 studio」时留在旧壳的
  // zh-CN.ts 里没跟过来，查不到就原样返回键名 —— 线上表现为
  // 「下拉占位符写着 common.selectText所属分类」「404 页按钮写着 error.returnToHome」。
  // 这里按组件真实使用补齐，而不是迁整份旧语言包（旧的 router/login/setting 词条已无人引用）。
  //
  // 与 `./zh-CN.ts`（壳词条）键集互不重叠，原因见 `./index.ts` 顶部。
  'common.inputText': '请输入',
  'common.selectText': '请选择',
  'common.startTimeText': '开始时间',
  'common.endTimeText': '结束时间',
  'common.required': '该项为必填项',
  'common.query': '查询',
  'common.reset': '重置',
  'common.delNoData': '请选择需要删除的数据',
  'action.edit': '编辑',
  'action.del': '删除',
  'error.noPermission': '抱歉，您无权访问此页面。',
  'error.pageError': '抱歉，您访问的页面不存在。',
  'error.networkError': '抱歉，服务器报告错误。',
  'error.returnToHome': '返回首页',
  'cropper.selectImage': '选择图片',
  'cropper.uploadSuccess': '上传成功',
  'cropper.modalTitle': '头像上传',
  'cropper.okText': '确认并上传',
  'cropper.btn_reset': '重置',
  'cropper.btn_rotate_left': '逆时针旋转',
  'cropper.btn_rotate_right': '顺时针旋转',
  'cropper.btn_scale_x': '水平翻转',
  'cropper.btn_scale_y': '垂直翻转',
  'cropper.btn_zoom_in': '放大',
  'cropper.btn_zoom_out': '缩小',
  'cropper.preview': '预览'
}
