import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import type { LibraryView } from '@generated/openapi/models'

import { CatalogAction } from '@/components/composed/catalog-action/catalog-action'
import { Badge } from '@platform/ui/components/generated/shadcn/badge'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@platform/ui/components/generated/shadcn/command'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@platform/ui/components/generated/shadcn/popover'

import { fetchLibrarySearchResources } from './commands'
import {
  createLibrarySearchIndex,
  searchLibraryMetadata,
  type LibrarySearchEntry,
} from './library-search'

export function LibrarySearchCommand({ libraries, onSelect }: Readonly<{
  libraries: Array<NonNullable<LibraryView>>
  onSelect: (entry: LibrarySearchEntry) => void
}>) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const resources = useQuery({
    queryKey: ['library-search-resources'],
    queryFn: fetchLibrarySearchResources,
    enabled: open,
  })
  const index = useMemo(
    () => resources.data ? createLibrarySearchIndex(libraries, resources.data) : [],
    [libraries, resources.data],
  )
  const matches = useMemo(() => searchLibraryMetadata(index, query), [index, query])

  const select = (entry: LibrarySearchEntry) => {
    onSelect(entry)
    setOpen(false)
    setQuery('')
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <CatalogAction elementKey="studio.library.search" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(34rem,calc(100vw-2rem))] p-0">
        <Command shouldFilter={false}>
          <CommandInput aria-label="搜索元数据" onValueChange={setQuery} placeholder="搜索库、功能、模型、DTO、Controller 或路径" value={query} />
          <CommandList>
            {resources.isPending ? <CommandItem disabled>正在读取元数据目录</CommandItem> : null}
            {resources.error ? <CommandItem disabled>{resources.error.message}</CommandItem> : null}
            {!resources.isPending && !resources.error ? <CommandEmpty>{query.trim() ? '没有匹配的元数据' : '输入关键词开始搜索'}</CommandEmpty> : null}
            {matches.length ? (
              <CommandGroup heading={`搜索结果 · ${matches.length}`}>
                {matches.map((entry) => (
                  <CommandItem key={entry.key} onSelect={() => select(entry)} value={entry.key}>
                    <Badge variant="outline">{entry.category}</Badge>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <strong>{entry.label}</strong>
                      <small>{entry.detail}</small>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
