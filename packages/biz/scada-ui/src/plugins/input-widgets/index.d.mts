import type { CanvasPlugin } from '../../../../../common/canvas-kernel/src/plugin/types.d.mts'

/** 输入控件的稳定图元编码：图纸与模板参数都按这里的字符串落库。 */
export const INPUT_WIDGET_CODES: {
  textInput: 'input-text'
  textArea: 'input-textarea'
  numberInput: 'input-number'
  selectInput: 'input-select'
  selectList: 'input-select-list'
  radioGroup: 'input-radio-group'
  checkboxGroup: 'input-checkbox-group'
  switchRow: 'input-switch-row'
  sliderRow: 'input-slider-row'
  searchInput: 'input-search'
  dateInput: 'input-date'
  timeInput: 'input-time'
  passwordInput: 'input-password'
  tagInput: 'input-tags'
  uploadBox: 'input-upload'
  formRow: 'input-form-row'
}

export const INPUT_WIDGETS_PLUGIN: CanvasPlugin
