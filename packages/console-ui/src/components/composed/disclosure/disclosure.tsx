import type { ReactNode } from 'react'
import { useState } from 'react'

import { Button } from '@platform/ui/components/generated/shadcn/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@platform/ui/components/generated/shadcn/collapsible'

export function Disclosure({ children, defaultOpen = false, label }: Readonly<{
  children: ReactNode
  defaultOpen?: boolean
  label: ReactNode
}>) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <Collapsible onOpenChange={setOpen} open={open}>
      <CollapsibleTrigger className="disclosure-trigger" asChild>
        <Button type="button" variant="ghost">{label}</Button>
      </CollapsibleTrigger>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  )
}
