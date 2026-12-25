import type { Component } from 'vue'
import InputPassword from '../../input-password/InputPassword.vue'
import { Editor } from '@zjarlin/ui-editor/editor'
import { UploadImg, UploadImgs, UploadFile } from '@zjarlin/ui-uploader/upload-file'
import type { ComponentName, Recordable } from '@zjarlin/ui-foundation/types/schema'
import { UiAutocomplete, UiCascader, UiCheckboxGroup, UiColorPicker, UiDatePicker, UiDivider, UiInput, UiInputNumber, UiRadioGroup, UiRate, UiSelect, UiSelectV2, UiSlider, UiSwitch, UiTimePicker, UiTimeSelect, UiTransfer, UiTreeSelect } from '@zjarlin/ui-overlay'

const componentMap: Recordable<Component, ComponentName> = {
  Radio: UiRadioGroup,
  Checkbox: UiCheckboxGroup,
  CheckboxButton: UiCheckboxGroup,
  Input: UiInput,
  Autocomplete: UiAutocomplete,
  InputNumber: UiInputNumber,
  Select: UiSelect,
  Cascader: UiCascader,
  Switch: UiSwitch,
  Slider: UiSlider,
  TimePicker: UiTimePicker,
  DatePicker: UiDatePicker,
  Rate: UiRate,
  ColorPicker: UiColorPicker,
  Transfer: UiTransfer,
  Divider: UiDivider,
  TimeSelect: UiTimeSelect,
  SelectV2: UiSelectV2,
  TreeSelect: UiTreeSelect,
  RadioButton: UiRadioGroup,
  InputPassword: InputPassword,
  Editor: Editor,
  UploadImg: UploadImg,
  UploadImgs: UploadImgs,
  UploadFile: UploadFile
}

export { componentMap }
