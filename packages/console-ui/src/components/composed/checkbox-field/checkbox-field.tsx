import { useId } from 'react'

import { Checkbox } from '@platform/ui/components/generated/shadcn/checkbox'
import { Field, FieldLabel } from '@platform/ui/components/generated/shadcn/field'

export function CheckboxField({
  ariaLabel,
  checked,
  disabled,
  label,
  onChange,
}: Readonly<{
  ariaLabel?: string
  checked: boolean
  disabled?: boolean
  label: string
  onChange: (checked: boolean) => void
}>) {
  const id = useId()
  return (
    <Field className="checkbox-field" data-disabled={disabled} orientation="horizontal">
      <Checkbox
        aria-label={label ? undefined : ariaLabel}
        checked={checked}
        disabled={disabled}
        id={id}
        onCheckedChange={(next) => onChange(next === true)}
      />
      {label ? <FieldLabel htmlFor={id}>{label}</FieldLabel> : null}
    </Field>
  )
}
