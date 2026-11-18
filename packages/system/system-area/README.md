# 地区管理页面包

包名 `@zjarlin/system-area-ui`：维护地区树（行政区划），并提供按 IP 反查地区的查询弹窗。

## 页面

| 页面 | 组件路径 | 后端 component |
| --- | --- | --- |
| 地区管理（列表页） | [frontend/views/system/area/index.vue](frontend/views/system/area/index.vue) | `system/area/index` |
| 地区/IP 查询（表单弹窗） | [frontend/views/system/area/AreaForm.vue](frontend/views/system/area/AreaForm.vue) | 无（由列表页引用） |

- 列表页只写 `v-meta="{ parentName: '系统管理', name: '地区管理' }"`：路由记录名 `SystemArea` 由同文件
  `defineOptions({ name })` 推导，路径按文件位置推导（`system/area/index.vue` → `/system/area`），
  用 `el-table-v2` 渲染树表（`getAreaTree()` 一次性取整棵树，前端不分页）。
- 页头唯一的动作按钮文案是「IP 查询」，打开 `AreaForm` 弹窗：填入 IP 调用 `getAreaByIp(ip)`
  回填结果，**不写库**，是只读查询而不是地区增删改。
- 列表页没有新增/编辑/删除入口，地区数据不在这个页面维护。

## 入口与依赖

[pages.ts](pages.ts) 只有一行：

```ts
export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')
```

`peerDependencies` 只声明 `vue@^3.5`、`element-plus@^2.9`、`@zjarlin/system-api`，
**不使用 `@zjarlin/ui-kit`**（本包是少数只用 Element Plus 原生组件的页面包）。

接口来自 `@zjarlin/system-api/system/area`：`getAreaTree()` → `GET /system/area/tree`，
`getAreaByIp(ip)` → `GET /system/area/get-by-ip`。后端在 `studio/lib/system/area`，
`AreaController.routeKey = "/system/area"`。

## 装配方式

页面由后端菜单的 `component` 字段（`system/area/index`）解析到本包页面；宿主只安装本包依赖，
不写第二份路由表。本应用（`ui`）当前**没有**安装 `@zjarlin/system-area-ui`，
平台种子的「地区管理」菜单也在 `V20261031_120000__disable_unsupported_menus.sql` 里被停用；
需要时先加依赖，再用迁移把菜单 `status/visible` 打开。

## 验证

```bash
cd ui && npm run typecheck
```

本仓的构建与测试在 182 TeamCity 执行，本机不做构建。
