# 实体注册（`@Entity` 声明与 DI 收集）

> 从 `studio/AGENTS.md` 迁出（判据与措辞沿用原文件；相对链接已按新位置改写，个别过期数字已按 2026-12-05 的仓库现状核实更新）。studio 是独立 git 子仓，它的 `AGENTS.md`
> 与包级 `AGENTS.md` 共用同一份 32768 字节项目指令预算，超出的尾部会被静默丢弃；
> 本文件不计入预算，按需打开。

## 实体注册（`@Entity` 声明与 DI 收集）

**没有第二份实体清单。**「装了哪个包」就是「有哪张表」的唯一事实来源，装配不写数组、不写 import 清单：

| 环节 | 位置                                          | 写法                                                                                                                                                      |
| ---- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 声明 | 功能包 `<pkg>/backend/entities.ts`            | `defineEntity('IotNode', 'iot_node', [], { … })`：纯数据、无 IO                                                                                           |
| 登记 | 同包 `<pkg>/backend/entities-contribution.ts` | `@Single(EntityContribution) class XxxEntityContribution extends EntityContribution { readonly id = '@zjarlin/<pkg>'; readonly entities = XXX_ENTITIES }` |
| 出口 | 同包 `package.json` 的 `./entities`           | 副作用 import 这个子路径即完成登记（`@Single` 在模块求值期写入装饰器注册表）                                                                              |
| 收集 | 宿主 `backend-ts/src/app/model-registry.ts`   | `root.di.getAll(EntityContribution)` → `entitiesOfContributions()` → `splitModelsOfDescriptors()` → `useEntityShapes()`                                   |
| 生成 | 宿主 `backend-ts/scripts/bundle-entities.ts`  | 扫宿主 `package.json` 直接依赖里谁导出 `./entities`，产出 `entities.generated.ts`（可提交，有用例守过期）                                                 |

- 一张表 = 在包的 `entities.ts` 里加一条 `defineEntity`，并让贡献类的 `entities` 数组包含它；**不要**去改宿主装配文件。
- 复合主键表（ts-grm 的 `model()` 只收单个 `idKey`）由宿主 `EXPECTED_UNREGISTERED` 显式列出并双向校验：清单里少一个、多一个都在装配期响亮失败，不会静默退化成「端点 500」。
- 迁移 CLI 与运行时读**同一批类**：CLI 走 `entityContributionsFromProviders(decoratedProviders())`（无容器），运行时走 `getAll(EntityContribution)`（有容器），两条路的实体集必然一致。
- 功能包 `backend/` 里不要 import 描述符或驱动类型：表声明属于装配层，功能包只声明「我要哪些属性」。
