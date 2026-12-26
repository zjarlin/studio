<!-- 数据字典 Select 选择器：供 form-create 规则里的 dict-select 字段使用 -->
<template>
  <UiSelect v-if="selectType === 'select'" style="width: 100%" v-bind="attrs">
    <UiOption
      v-for="(dict, index) in getDictOptions"
      :key="index"
      :label="dict.label"
      :value="dict.value"
    />
  </UiSelect>
  <UiRadioGroup
    v-if="selectType === 'radio'"
    style="width: 100%"
    v-bind="attrs"
  >
    <UiRadio
      v-for="(dict, index) in getDictOptions"
      :key="index"
      :value="dict.value"
    >
      {{ dict.label }}
    </UiRadio>
  </UiRadioGroup>
  <UiCheckboxGroup
    v-if="selectType === 'checkbox'"
    style="width: 100%"
    v-bind="attrs"
  >
    <UiCheckbox
      v-for="(dict, index) in getDictOptions"
      :key="index"
      :label="dict.label"
      :value="dict.value"
    />
  </UiCheckboxGroup>
</template>

<script lang="ts" setup>
import {
  UiCheckbox,
  UiCheckboxGroup,
  UiOption,
  UiRadio,
  UiRadioGroup,
  UiSelect,
} from "@zjarlin/ui-overlay";
import { computed, useAttrs } from "vue";
import {
  getBoolDictOptions,
  getIntDictOptions,
  getStrDictOptions,
} from "../../dict-store.js";
import type { DictSelectProps } from "./types.js";

/**
 * 字典下拉字段（form-create 的 `dict-select`）。
 *
 * 它以前在 `@zjarlin/ui-form-kit/form-create`：那里的理由是「form-create 的字段适配器
 * 都放一起」。但字段适配分两种——`useApiSelect` 只认「一个返回列表的 URL」，与业务无关；
 * 本组件只认 `dictType`，选项来自字典 store，是**字典领域的实例化**。
 *
 * 判据还是「这段知识属于谁」：把 `dict-select` 与 `useApiSelect` 放一起，会让 ui-kit
 * 为了一个业务字段去 import 字典 store（`common → system` 的上行边），
 * 而 ui-kit 的字典依赖已经整块搬到本包。现在：
 *
 *   * 通用「URL → 选项」：`@zjarlin/ui-form-kit/form-create` 的 `useApiSelect`；
 *   * 字典「dictType → 选项」：本文件，入口 `@zjarlin/system-dict-ui/DictSelect.vue`。
 */
defineOptions({ name: "DictSelect" });

const attrs = useAttrs();

const props = withDefaults(defineProps<DictSelectProps>(), {
  valueType: "str",
  selectType: "select",
});

// 选项直接读本包 store（同一份读模型，`getDictObj` / `DictTag` 也是它）：
// 不绕宿主端口，因为「怎么把字典值转成选项」正是本包自己的知识。
const getDictOptions = computed(() => {
  switch (props.valueType) {
    case "str":
      return getStrDictOptions(props.dictType);
    case "int":
      return getIntDictOptions(props.dictType);
    case "bool":
      return getBoolDictOptions(props.dictType);
    default:
      return [];
  }
});
</script>
