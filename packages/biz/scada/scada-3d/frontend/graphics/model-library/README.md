# GLB 目录

供[三维图元工坊](../industrial-symbols/README.md)与工业场景回放共用。这里只管理素材索引，不再提供第二套工作台页面、选中状态或 WebGL 视口。

- `models.catalog.mjs` 通过 Vite 的 `?url` 建立 `@scada-resource/glb/**/*.glb` 的目录，`specs/targets.json` 只补充名字，未登记的文件仍可选。目录不预加载网格二进制。
- `models.core.mjs` 从最后一个 `glb/` 段取得稳定标识，兼容别名、宿主相对路径和素材包路径。按相对路径而非打包 URL 区分条目。即使 `flowmeter.glb` 和 `electromagnetic-flowmeter.glb` 内容相同，两份历史引用也必须可解析。
- 工坊按分类展示、按名称或路径搜索。图元仅保存 `modelId`。`IndustrialViewport` 通过 `scene-models.ts` 按需加载模型。预览切换成功后回收旧网格，撤销或关闭时不会让迟到的加载结果覆盖当前预览。
- 同名 SVG 是 GLB 的等轴测投影，源自 `tools/blender` 的同一份参数化几何。已有图元依赖的模型不能随意改名或删除。

仓库根执行 `node --test studio/packages/biz/scada/scada-3d/tests/model-{catalog,glb}.test.mjs` 核对清单、分类、搜索与网格载入。浏览器验收与截图统一见[三维图元工坊](../industrial-symbols/README.md)。
