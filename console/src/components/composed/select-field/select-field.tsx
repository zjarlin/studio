import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@platform/ui/components/generated/shadcn/select'

export interface SelectFieldOption {
  value: string
  label: string
}

export function SelectField({
  ariaLabel,
  className,
  disabled,
  onChange,
  options,
  placeholder,
  value,
}: Readonly<{
  ariaLabel?: string
  className?: string
  disabled?: boolean
  onChange: (value: string) => void
  options: SelectFieldOption[]
  placeholder?: string
  value: string
}>) {
  const emptyValue = '__select_empty__'
  const selectedValue = value || emptyValue
  return (
    <Select disabled={disabled} onValueChange={(next) => onChange(next === emptyValue ? '' : next)} value={selectedValue}>
      <SelectTrigger aria-label={ariaLabel} className={className}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {options.map((option) => (
            <SelectItem key={option.value || emptyValue} value={option.value || emptyValue}>{option.label}</SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
