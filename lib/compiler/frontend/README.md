# 前端源码编译器

根据低代码 LSI 生成可编辑的 CRUD 列表、查看弹窗与表单，直接复用前端项目中由 OpenAPI 生成的 API 模块。启用 `GET` 的分页模型自动生成“查看”动作；生成结果只写入全新的模型目录，目录已存在时整组跳过，后续代码完全由业务项目维护。

列表路由配置 `treeTable` 后生成左树右表页面。树接口统一返回 `id`、`name`、`children`；拖拽统一调用树源模型的 `move` 接口。

产品列表只需声明分类树：

```json
{
  "treeModelCode": "iotProductCategory",
  "queryParameter": "categoryId",
  "draggable": true
}
```

设备列表仍使用同一模板。树中项目节点标记为 `nodeType: "project"`，分类节点标记为 `nodeType: "category"`，配置负责把节点选择映射到右表查询参数：

```json
{
  "treeModelCode": "iotDeviceCategory",
  "queryParameter": "categoryId",
  "queryValueProperty": "rawId",
  "nodeTypeProperty": "nodeType",
  "queryParameterByNodeType": {
    "project": "projectId",
    "category": "categoryId"
  },
  "draggable": true
}
```
