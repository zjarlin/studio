# 数据字典页面包

包名 `@zjarlin/system-dict-ui`：字典类型 / 字典项两个页面、字典读模型、标签组件与取数插件。

## 为什么是一个包

字典的六件事住在一处，而不是散在 ui-kit 的几个后缀目录里：

| 知识 | 位置 | 入口 |
| --- | --- | --- |
| 端口契约与读模型类型 | [shared/index.ts](shared/index.ts) | `@zjarlin/system-dict-ui/shared` |
| store、`DICT_TYPE`、`get*DictOptions` | [frontend/dict-store.ts](frontend/dict-store.ts) | `@zjarlin/system-dict-ui/dict` |
| 后端精简字典的解析 | [shared/dict-data.mjs](shared/dict-data.mjs) | `@zjarlin/system-dict-ui/dict-data` |
| 取数那一跳（容器里的请求端口） | [frontend/cordis-plugin.ts](frontend/cordis-plugin.ts) | `@zjarlin/system-dict-ui/cordis-plugin` |
| 标签组件 | [frontend/components/dict-tag/](frontend/components/dict-tag/README.md) | `@zjarlin/system-dict-ui/DictTag.vue` |
| 表单字段（下拉/单选/多选） | [frontend/components/dict-select/](frontend/components/dict-select/README.md) | `@zjarlin/system-dict-ui/DictSelect.vue` |
| 模板全局注册 | [frontend/page-components.ts](frontend/page-components.ts) | `@zjarlin/system-dict-ui/page-components` |

以前它们分居 `ui-kit/shared/dict.ts`（契约）、`ui-kit/frontend/host/dict.ts`（只读访问器 +
`DICT_TYPE`）、`ui-kit/frontend/utils/dict.ts`（可变 store）与 `ui-kit/components/dict-tag/`
（标签）。判据是**这段知识属于谁**：全部在回答字典问题，与「通用组件像素」无关，
只是历史上先落在 ui-kit。现在页面**不再经 ui-kit 拿字典**——「要不要字典」与
「要不要 ui-kit」是两个独立的安装决定。

不内置 demo 种子：演示数据由宿主的 demo transport 提供，本包只负责解析与渲染。

## 组件

| 组件 | 入口 | 说明 |
| --- | --- | --- |
| [`DictTag`](./frontend/components/dict-tag/README.md) | `@zjarlin/system-dict-ui/DictTag.vue` | 按字典把值渲染成标签（颜色取自 `colorType`） |
| [`DictSelect`](./frontend/components/dict-select/README.md) | `@zjarlin/system-dict-ui/DictSelect.vue` | 按字典把 `dictType` 渲染成下拉 / 单选 / 多选（form-create 的 `dict-select`） |

## 页面

| 页面 | 组件路径 | 后端 component |
| --- | --- | --- |
| 字典类型（列表页） | [frontend/views/system/dict/index.vue](frontend/views/system/dict/index.vue) | `system/dict/index` |
| 字典类型表单 | [frontend/views/system/dict/DictTypeForm.vue](frontend/views/system/dict/DictTypeForm.vue) | 无（由列表页引用） |
| 字典项（列表页） | [frontend/views/system/dict/data/index.vue](frontend/views/system/dict/data/index.vue) | `system/dict/data/index` |
| 字典项表单 | [frontend/views/system/dict/data/DictDataForm.vue](frontend/views/system/dict/data/DictDataForm.vue) | 无（由列表页引用） |

[pages.ts](pages.ts) 用 `import.meta.glob` 收本包页面，由后端菜单 `component` 解析到具体页面；
宿主只安装依赖，不写第二份路由表。

## 装配

- `./di`（[shared/api.ts](shared/api.ts)）注册后端那半边；
- `./cordis-plugin`（[frontend/cordis-plugin.ts](frontend/cordis-plugin.ts)）**拿到会话之后**拉字典，
  并在同一个插件里用 `createVueEffectPlugin` 调用 `installDictPageComponents` 注册 `<DictTag>`。

### 取数时机：登录之后，不是装配期

本插件在 `final` 阶段装配，那时登录页已经在渲染、**还没有令牌**。装配期硬拉一次只会得到
`{"code":401}`，并在登录页弹一条红条（实测与插件注册表那批 401 一起刷满屏）。
所以「没有会话」不是失败，是还没到该拉的时候：

- 装配期只在 `host:auth.hasSession()` 为真时拉（没有认证端口 = 独立预览/夹具，照拉）；
- 订阅 `sessionRevision`：**无 → 有**补拉一次（否则登录后字典永远是空的 ——
  症状是 `/system/user` 的类型/性别列全空白，只有手动进一次字典数据页才好）；
  **有 → 无**（退出/换人）调 `clearDictMap()` 清空三个强类型缓存，避免沿用上一个人的标签文案。

登录不是重新装配：`final` 阶段的插件一共只 `apply` 一次，所以补拉只能走订阅，不能指望重装。

### `<DictTag>` 的全局注册必须挂在本包的插件上

组件随包拆分从 ui-kit 搬到本包时，注册动作也搬到了 `./page-components`，但有一段时间
**没有任何调用点**：字典数据全都加载好了（`getDictTypes()` 有 19 个类型），页面里
`<dict-tag :type="common_status" :value="1" />` 却渲染成空行，只有 dev 下 Vue 打一行
`Failed to resolve component: dict-tag`。所以注册写在 `./cordis-plugin` 里 ——
「装不装字典」与「装不装 ui-kit 的通用组件」仍然是两个独立决定，不需要在宿主里多写一句。
