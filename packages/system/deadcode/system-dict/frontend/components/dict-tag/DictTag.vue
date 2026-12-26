<script setup lang="ts">
import { UiTag } from "@zjarlin/ui-overlay";
import { computed } from "vue";
// 字典读模型就在本包的 store 里（`system-dict` 是字典领域知识的归属地）：
// 不再经 ui-kit 的宿主端口转一手，组件与数据在同一包内。
import { isHexColor } from "@zjarlin/ui-foundation/style/color";
import {
  isArray,
  isBoolean,
  isNumber,
  isString,
} from "@zjarlin/ui-foundation/value/is";
import { getDictOptions } from "../../dict-store.js";

defineOptions({ name: "DictTag" });

const props = withDefaults(
  defineProps<{
    type: string;
    value?: string | number | boolean | Array<unknown> | null;
    /** 字符串分隔符，仅当 value 是字符串时生效。 */
    separator?: string;
    /** 每个 tag 之间的间隔。 */
    gutter?: string;
  }>(),
  { value: undefined, separator: ",", gutter: "5px" },
);

const valueArr = computed<string[]>(() => {
  const value = props.value;
  if (isNumber(value) || isBoolean(value)) return [String(value)];
  if (isString(value)) return value.split(props.separator);
  if (isArray(value)) return value.map(String);
  return [];
});

const matched = computed(() => {
  if (!props.type) return [];
  // 解决自定义字典标签值为零时标签不渲染的问题
  if (props.value === undefined || props.value === null || props.value === "")
    return [];
  const dictOptions = getDictOptions(props.type);
  return dictOptions
    .filter((dict) => valueArr.value.includes(dict.value as string))
    .map((dict) => {
      // 不修改宿主字典对象，避免一次渲染污染后续页面的颜色
      const colorType =
        dict.colorType + "" === "primary" || dict.colorType + "" === "default"
          ? ""
          : dict.colorType;
      const hex =
        dict.cssClass && isHexColor(dict.cssClass) ? dict.cssClass : "";
      return {
        label: dict.label,
        type: (colorType || undefined) as
          | "primary"
          | "success"
          | "warning"
          | "info"
          | "danger"
          | undefined,
        color: hex,
        // 旧实现只在自定义背景色时把文字染白，cssClass 本身不当作 class 使用
        useWhiteText: Boolean(dict.cssClass),
      };
    });
});
</script>

<template>
  <div
    v-if="matched.length"
    class="dict-tag"
    :style="{
      display: 'inline-flex',
      gap: gutter,
      justifyContent: 'center',
      alignItems: 'center',
    }"
  >
    <UiTag
      v-for="(dict, index) in matched"
      :key="index"
      :style="dict.useWhiteText ? 'color: #fff' : ''"
      :type="dict.type"
      :color="dict.color"
      :disable-transitions="true"
    >
      {{ dict.label }}
    </UiTag>
  </div>
</template>
