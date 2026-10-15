const MODIFIERS = ['Ctrl', 'Alt', 'Shift', 'Meta']
const KEY_CODES =
  /^(?:Key[A-Z]|Digit[0-9]|F(?:[1-9]|1[0-9]|2[0-4])|Arrow(?:Up|Down|Left|Right)|Enter|Escape|Space|Tab|Backspace|Delete|Home|End|PageUp|PageDown|Insert|Numpad(?:[0-9]|Add|Subtract|Multiply|Divide|Decimal|Enter))$/

/** 等价键使用 KeyboardEvent.code，修饰键顺序固定，避免键盘布局改变图纸语义。 */
export function normalizeEquivalentKey(value) {
  if (value == null || value === '') return undefined
  if (typeof value !== 'string' || value.length > 80) throw new Error('invalidEventBindings')
  const parts = value.split('+').map((part) => part.trim())
  if (parts.some((part) => !part)) throw new Error('invalidEventBindings')
  const code = parts.pop()
  const modifiers = new Set(parts)
  if (!code || !KEY_CODES.test(code) || modifiers.size !== parts.length) {
    throw new Error('invalidEventBindings')
  }
  if ([...modifiers].some((modifier) => !MODIFIERS.includes(modifier))) {
    throw new Error('invalidEventBindings')
  }
  return [...MODIFIERS.filter((modifier) => modifiers.has(modifier)), code].join('+')
}

export function keyboardChord(event) {
  const modifiers = [
    event.ctrlKey ? 'Ctrl' : '',
    event.altKey ? 'Alt' : '',
    event.shiftKey ? 'Shift' : '',
    event.metaKey ? 'Meta' : ''
  ].filter(Boolean)
  return normalizeEquivalentKey([...modifiers, event.code].join('+'))
}
