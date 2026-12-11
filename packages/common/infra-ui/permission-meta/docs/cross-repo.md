# 跨仓库接入、资源扩展与同步端口

> 从包根 `AGENTS.md` 迁出。

仓库内以 `workspace:*` 依赖即可。**跨仓库不要复制源码副本**，用本包 `bun pm pack` 出的 tgz：

```bash
cd studio/packages/common/infra-ui/permission-meta && bun pm pack    # → zjarlin-permission-meta-<version>.tgz
```

宿主把 tgz 放进自己的 `vendor/` 并以 `file:vendor/...tgz` 依赖（microkernel-admin 就是这么做的，
见该仓库 `vendor/README.md`）。理由与约束：

- 公司项目在稳定前只在内部 GitLab 开发，不推 GitHub，也不用外网 git 依赖；
- npm 上没有该包，tgz 是唯一「不引入第二份源码、不需要凭证」的接法；
- tgz 里是编译好的 `dist/`：包从 `node_modules` 加载，Node 的类型剥离不支持 `node_modules` 下的 `.ts`，
  源码 exports 只在 workspace 内有效；
- 改了源码就重跑 `bun run pack` 并覆盖宿主的 tgz（版本号不变时会因 integrity 变化需要 `bun install` 重装）；
- `vite` / `vue` 是 peer，由宿主提供；升级 `@vitejs/plugin-vue` 或 Vite 大版本时，回看 `vite.ts` 里对
  `api.options.template.compilerOptions` 的读取——这是与 plugin-vue 唯一的耦合点。

## 资源扩展与同步端口

页面装配使用 `./page-catalog-plugin` 的 `pageCatalog()`（已包含 `permissionMeta()`，不要重复安装）。只发现宿主运行时 `dependencies` 中的 `/pages` 导出。诊断工具共用 `./page-packages` 和 `./menu-catalog`，不得恢复全仓扫描或另写正则解析菜单。

布局插件使用 宿主注册模块里的布局插件清单 发现宿主直接依赖导出的 `./layout-plugin`，生成 宿主真实注册模块（`ui/src/host/registrations.ts`）。布局插件自身通过 `@zjarlin/layout` 的 Symbol 扩展点注册，由宿主 `layout/contributions` 插件在当前 Cordis 根下装载；注册表经 `layout/vue-host` 注入 Vue。不要另起 `new Context()` 装载布局插件，也不要恢复 `App.vue` 手工组件参数装配。

Cordis 业务插件使用 宿主注册模块里的 Cordis 插件清单 发现宿主直接依赖导出的 `./cordis-plugin`，生成 宿主真实注册模块（`ui/src/host/registrations.ts`）；同一入口也会导入直接依赖导出的 `./di`，确保注解 provider 在 DI 桥接初始化前进入元数据。DI 不扫描源码目录，不为每个服务恢复空的 Cordis 插件清单；实现类由桥接层统一 `getAll` 后转成 `ctx.provide`。

### 扩展点（不要改采集器）

菜单只是内置的 `CatalogExtension`（`name: 'menu'`, `provides: ['menu']`）。动作、接口、字典等资源一律实现 `CatalogExtension`，通过 `pageCatalog({ extensions })` 注册；不要在 `menu-catalog.ts` 里继续加资源类型分支。

| 回调 | 时机 |
| --- | --- |
| `beforeScan(ctx)` | 扫描前；拉远端契约、重置跨文件状态 |
| `scanFile(file, ctx)` | 每个 `.vue` 解析后返回增量 |
| `afterScan(draft, ctx)` | 全部文件扫描完；跨文件合并/冲突校验 |
| `transform(draft, ctx)` | 生成快照前；裁剪或补声明 |
| `beforeEmit(snapshot, ctx)` | 写盘/上报前（仅在提供 emit 时执行） |
| `afterEmit(snapshot, ctx)` | 写盘/上报后（仅在提供 emit 时执行） |

- 执行顺序按 `order`（等价 `@Order`）升序；同一实例一次构建内复用。
- `beforeScan/scanFile/afterScan/transform` 在 `load` 与 `generateBundle` 各执行一次，必须幂等；副作用放 `emit`。
- 消费方注册 `provides: ['menu']` 的扩展即可替换内置菜单来源，不再强制叠加。
- `CatalogDraft.addMenu` 是唯一写入口：同一 `metaId` 内容不同立即失败，后写不能覆盖。
- 扩展附加数据用 `addMetadata(key, value)`；只进 `virtual:page-catalog` 的 `metadata`，不进入后端菜单载荷。

### 同步端口

包不绑定 `/system/menu/metadata/sync`，也不依赖 axios。宿主实现 `CatalogSink.save(payload)`，用 `createCatalogSync({ catalog, sink, hooks, shouldSync })` 接入；`beforeSync/afterSync/onError` 是同步生命周期，`run()` 并发共享同一次提交。

### 页面装配规则

模板最外层的 `v-meta` 就是页面锚点，`page: true` 不用写；身份由包名 + 组件路径决定，`v-meta:id` 只在后端已存了该行、需要钉住时才保留。`el-button` 的文案自动成为 `type: 3` 按钮，`v-if="$hasPermi([...])"` / `<Auth permi="...">` 里的权限码落进 `permission`。宿主后端负责人工覆盖和角色授权，插件只生成契约。测试包含依赖卸载、确定性、冲突和无效声明；消费宿主另有实际 Vite 构建回归。

宿主使用 `src/pages` 或多个生成目录时，传入 `pageCatalog({ hostViews: ['src/pages', 'src/views'] })`；页面注册与菜单扫描共用这些根目录，组件路径相对各自根目录，重复路径会报错。复用包仍通过 `/pages` 导出和页面目录约定（`frontend/views` 或历史 `src/views`）发现。仓库以 submodule 固定源码时可用 `file:` 依赖，在远端流水线先构建本包 `dist`，不复制页面或编译器。
