/**
 * 工作台切片的组件私有类型。
 *
 * 这里放的是「只在本切片组件之间流转」的形状：它们依赖组件的内部实现
 * （`FinderNode.data`、状态点位的配色档位），复制进包的 `shared/` 会让
 * 契约反向耦合到 `frontend/`。跨页面、跨包复用的后端契约在包的 `shared/index.ts`。
 */
import type { ExplorerRoot } from './explorer-tree.mjs'

/** 采集状态徽标的文案与配色档位；`tone` 只驱动样式类，不参与业务判断。 */
export interface CollectionState {
  label: string
  tone: 'neutral' | 'pending' | 'running' | 'stopped'
}

/**
 * 分栏里一个节点携带的宿主身份。
 *
 * `Finder` 不解释 `data`，由本切片把它解释成「哪个根、哪一类、哪个标识」；
 * 三处（选中、双击、图标、右键）都从这一份形状读，不再各写一遍断言。
 */
export interface NodeData {
  root: ExplorerRoot
  kind: 'folder' | 'category' | 'item'
  folderId?: string
  /** 图元的分类键（原始值）；分类目录与分类下的条目都带。 */
  category?: string
  /** 设备族键：子族目录与分类下带设备族的条目才带。 */
  group?: string
  code?: string
}
