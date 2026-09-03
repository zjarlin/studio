import { Boxes, ChevronDown, ChevronRight, Folder, FolderOpen } from 'lucide-react'
import type { LibraryFeatureView, LibraryView } from '@generated/openapi/models'

type Library = NonNullable<LibraryView>
type LibraryFeature = NonNullable<LibraryFeatureView>

export function LibraryTree({ features, libraries, onFeatureSelect, onLibrarySelect, selectedFeatureId, selectedLibraryId }: Readonly<{
  features: LibraryFeature[]
  libraries: Library[]
  onFeatureSelect: (featureId: number) => void
  onLibrarySelect: (libraryId: number) => void
  selectedFeatureId?: number
  selectedLibraryId: number
}>) {
  const byId = new Map(features.map((feature) => [feature.id, feature]))

  return (
    <aside className="library-tree-panel">
      <header><strong>Library</strong><span>{libraries.length} 个</span></header>
      <div aria-label="Library 与功能目录" className="library-tree" role="tree">
        {libraries.map((library) => {
          const active = library.id === selectedLibraryId
          return (
            <div className="library-tree-root" key={library.id}>
              <button aria-expanded={active} className={active ? 'is-active' : undefined} onClick={() => onLibrarySelect(library.id)} role="treeitem" type="button">
                {active ? <ChevronDown /> : <ChevronRight />}
                {active ? <FolderOpen /> : <Folder />}
                <span><strong>{library.displayName}</strong><small>{library.code}</small></span>
              </button>
              {active && (
                <div role="group">
                  {features.map((feature) => {
                    const depth = featureDepth(feature, byId)
                    return (
                      <button
                        aria-level={2 + depth}
                        aria-selected={feature.id === selectedFeatureId}
                        key={feature.id}
                        onClick={() => onFeatureSelect(feature.id)}
                        role="treeitem"
                        style={{ paddingLeft: `${10 + depth * 16}px` }}
                        type="button"
                      >
                        <Boxes />
                        <span><strong>{feature.name}</strong><small>{feature.featureCode}</small></span>
                      </button>
                    )
                  })}
                  {!features.length && <span className="library-tree-empty">尚未创建功能目录</span>}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </aside>
  )
}

function featureDepth(feature: LibraryFeature, byId: Map<number, LibraryFeature>): number {
  let depth = 0
  let parentId = feature.parentId
  const visited = new Set<number>()
  while (parentId != null && !visited.has(parentId)) {
    visited.add(parentId)
    const parent = byId.get(parentId)
    if (!parent) break
    depth += 1
    parentId = parent.parentId
  }
  return depth
}
