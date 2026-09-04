import { createFileRoute } from '@tanstack/react-router'

import { ConsoleCatalogPage, parseConsoleSearch } from '@platform/console-ui'

export const Route = createFileRoute('/$')({
  validateSearch: parseConsoleSearch,
  component: ConsoleCatalogPage,
})
