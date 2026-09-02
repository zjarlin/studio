import { Checkbox } from '@platform/ui/components/generated/shadcn/checkbox'

export function CheckboxField({
  checked,
  disabled,
  label,
  onChange,
}: Readonly<{
  checked: boolean
  disabled?: boolean
  label: string
  onChange: (checked: boolean) => void
}>) {
  return (
    <label className="checkbox-field">
      <Checkbox checked={checked} disabled={disabled} onCheckedChange={(next) => onChange(next === true)} />
      <span>{label}</span>
    </label>
  )
}
