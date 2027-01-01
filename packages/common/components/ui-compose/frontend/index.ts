export { default as Auth } from './components/high-level/auth/Auth.vue'
export { default as CardMatrix } from './components/high-level/card-matrix/CardMatrix.vue'
export { default as ContentCard } from './components/high-level/content-card/ContentCard.vue'
export { default as ContentWrap } from './components/high-level/content-wrap/ContentWrap.vue'
export { default as DetailWorkspacePanel } from './components/high-level/detail-workspace-panel/DetailWorkspacePanel.vue'
export { default as MatrixPage } from './components/high-level/matrix-page/MatrixPage.vue'
export {
  MATRIX_PAGE_SIZES,
  MATRIX_PAGE_SIZE,
  filterMatrixItems,
  flattenMatrixSections,
  pageMatrixSections
} from './components/high-level/matrix-page/matrix-page.mjs'
export { default as SectionList } from './components/high-level/section-list/SectionList.vue'
export { default as SplitPane } from './components/high-level/split-pane/SplitPane.vue'
export {
  useWorkspacePanel,
  useWorkspacePanelEntry,
  useWorkspaceTools,
  type WorkspaceOwner
} from './components/high-level/detail-workspace-panel/registry.ts'
export { installPageComponents } from './page-components.ts'
