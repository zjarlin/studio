import { CatalogIconAction } from '@/components/composed/catalog-action/catalog-icon-action'
import { DataTable } from '@/components/composed/data-table/data-table'
import { Input } from '@platform/ui/components/generated/shadcn/input'

export function PathListEditor({ disabled, onChange, paths }: Readonly<{
  disabled: boolean
  onChange: (paths: string[]) => void
  paths: string[]
}>) {
  return <section className="dto-path-editor">
    <header className="resource-section-heading">
      <div><strong>排除路径</strong><span>{paths.length} 项</span></div>
      {!disabled && <CatalogIconAction elementKey="studio.library.dto.path.create" onClick={() => onChange([...paths, nextPath(paths)])} />}
    </header>
    <DataTable
      ariaLabel="DTO 排除路径"
      columns={[
        { key: 'path', header: '属性路径', cell: (_, row) => <Input aria-label="DTO 排除路径" disabled={disabled} onChange={(event) => onChange(paths.map((path, index) => index === row.index ? event.target.value : path))} value={row.path} /> },
        { key: 'index', header: '操作', width: '48px', cell: (_, row) => disabled ? null : <CatalogIconAction elementKey="studio.library.dto.path.delete" onClick={() => onChange(paths.filter((_, index) => index !== row.index))} variant="destructive" /> },
      ]}
      data={paths.map((path, index) => ({ path, index }))}
      emptyText="尚未排除来源属性"
      getRowId={(row) => String(row.index)}
    />
  </section>
}

function nextPath(paths: string[]): string {
  let index = paths.length + 1
  while (paths.includes(`property${index}`)) index += 1
  return `property${index}`
}
