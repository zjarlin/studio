# 产品与设备（功能切片）

一个功能一个切片：页面、接口、分类维护、详情/表单工作台与纯函数都在这里，
对外只暴露 `public.ts`。

```
views/iot/assets/
  index.vue            页面锚点（v-meta：/iot/device）
  public.ts            公开入口：其他切片/宿主只能从这里取
  AssetsWorkspace.vue  左产品树 + 右设备列表的编排容器
  api/                 产品/设备/产品分类/设备分类接口
  product/             产品详情 + 表单
  device/              设备详情 + 表单
  category/            分类维护抽屉（产品/设备同一份实现）+ 数据源描述
  asset-tree.mjs       资产树纯函数（可单测）
```

## 边界

- 其他切片要打开分类维护或详情工作台，只能 `import ... from '@iot/views/iot/assets/public'`；
  不得直接引 `category/CategoryManager.vue`、`api/device.ts` 等内部文件（门禁 `--feature-packages` 会报）。
- 组件库属于「装配」切片：这里通过 `views/iot/assembly/public` 取 `ComponentLibraryDrawer`。
- 分类筛选级联器的唯一实现在 `@ui-kit/components/TreeCascader`（组态筛选栏图元与生成页共用）：
  不要在本切片再写一份 `CategoryCascader`，否则「点名字＝选中、点箭头＝展开」这类交互修一处漏一处。
- `IotDevice/index.vue`、`IotProduct/index.vue`、`IotAgreement/index.vue` 只是后端菜单历史路径的
  转发页，都转到这里，不构成第二份实现。
