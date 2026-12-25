<template>
    <div v-if="config" class="actions-panel">
        <div class="heading"><strong>动作绑定</strong><UiSelect placeholder="添加模型动作" @change="addAction"><UiOption
                    v-for="a in availableActions" :key="a.key" :value="a.key"
                    :label="`${a.title} (${a.key})`" /></UiSelect></div>
        <UiCollapse>
            <UiCollapseItem v-for="(action, index) in config.actions" :key="action.key" :title="action.key"
                :name="action.key">
                <UiForm label-width="100px">
                    <UiFormItem label="执行方式"><UiRadioGroup
                            :model-value="action.methodAddress != null ? 'native' : 'steps'"
                            @update:model-value="setMode(action, $event)"><UiRadio
                                value="steps">顺序步骤</UiRadio><UiRadio
                                value="native">原生方法</UiRadio></UiRadioGroup></UiFormItem>
                    <template v-if="action.methodAddress != null">
                        <UiFormItem label="连接"><UiSelect v-model="action.connectionId"><UiOption
                                    v-for="c in nativeConnections('INVOKE')" :key="c.id" :value="c.id!"
                                    :label="c.name" /></UiSelect></UiFormItem>
                        <UiFormItem label="对象地址"><UiInput v-model="action.objectAddress"
                                placeholder="ns=2;s=Device" /></UiFormItem>
                        <UiFormItem label="方法地址"><UiInput v-model="action.methodAddress"
                                placeholder="ns=2;s=Reset" /></UiFormItem>
                        <UiFormItem label="参数顺序"><UiSelect v-model="action.argumentKeys" multiple allow-create
                                filterable default-first-option placeholder="对象参数按此顺序传入" /></UiFormItem>
                    </template>
                    <template v-else>
                        <UiTable :data="action.steps" border>
                            <UiTableColumn label="步骤" width="130"><template #default="{ row }"><UiSelect
                                        v-model="row.kind"><UiOption value="WRITE" label="写入属性" /><UiOption
                                            value="WAIT" label="等待反馈" /><UiOption value="DELAY"
                                            label="延时" /></UiSelect></template></UiTableColumn>
                            <UiTableColumn label="属性" min-width="180"><template #default="{ row }"><UiSelect
                                        v-if="row.kind !== 'DELAY'" v-model="row.propertyKey" filterable><UiOption
                                            v-for="p in properties" :key="p.key" :value="p.key"
                                            :label="p.key" /></UiSelect></template></UiTableColumn>
                            <UiTableColumn label="值 / 参数" min-width="230"><template #default="{ row }"><template
                                        v-if="row.kind !== 'DELAY'"><UiInput v-model="row.inputKey"
                                            placeholder="可填动作参数键；留空使用固定值" />
                                        <ValueEditor v-if="!row.inputKey" v-model="row.value" :schema="properties.find((p) => p.key === row.propertyKey)?.schema
                                            " />
                                    </template></template></UiTableColumn>
                            <UiTableColumn label="时间（毫秒）" width="175"><template #default="{ row }"><UiInputNumber
                                        v-if="row.kind === 'WAIT'" v-model="row.timeoutMillis" :min="100"
                                        :max="60000" /><UiInputNumber v-if="row.kind === 'DELAY'"
                                        v-model="row.delayMillis" :min="0" :max="60000" /></template></UiTableColumn>
                            <UiTableColumn label="顺序" width="145"><template #default="{ $index }"><UiButton link
                                        :disabled="$index === 0"
                                        @click="moveUp(action, $index)">上移</UiButton><UiButton link type="danger"
                                        @click="action.steps.splice($index, 1)">删除</UiButton></template></UiTableColumn>
                        </UiTable>
                        <UiButton class="spaced" @click="
                            action.steps.push({
                                kind: 'WRITE',
                                value: null,
                                timeoutMillis: 5000,
                                delayMillis: 1000
                            })
                            ">添加步骤</UiButton>
                    </template>
                    <UiButton class="spaced" type="danger" plain
                        @click="config.actions.splice(index, 1)">移除动作绑定</UiButton>
                </UiForm>
            </UiCollapseItem>
        </UiCollapse>
    </div>
</template>
<script setup lang="ts">
import { UiSelect, UiOption, UiForm, UiFormItem, UiRadioGroup, UiRadio, UiInput, UiTable, UiTableColumn, UiInputNumber, UiButton, UiCollapse, UiCollapseItem } from '@zjarlin/ui-overlay'
import { computed } from 'vue';
import ValueEditor from '../observations/ValueEditor.vue';
import type { ActionBinding } from '../shared/types.ts';
import type { AssemblyContext } from '../shared/useAssembly.ts';
const props = defineProps<{ context: AssemblyContext }>()
const config = computed(() => props.context.configuration.value!)
const properties = computed(() =>
    props.context.affordances.value.filter((p) => p.kind === 'PROPERTY')
)
const availableActions = computed(() =>
    props.context.affordances.value.filter(
        (a) => a.kind === 'ACTION' && !config.value.actions.some((b) => b.key === a.key)
    )
)
const nativeConnections = (capability: string) =>
    config.value.connections.filter((c) =>
        props.context.drivers.value
            .find((d) => d.driverId === c.driverId)
            ?.operations.includes(capability)
    )
function addAction(key: string) {
    config.value.actions.push({ key, argumentKeys: [], steps: [] })
}
function setMode(action: ActionBinding, mode: unknown) {
    action.connectionId = undefined
    action.objectAddress = mode === 'native' ? '' : undefined
    action.methodAddress = mode === 'native' ? '' : undefined
    action.steps = []
}
function moveUp(action: ActionBinding, index: number) {
    const [step] = action.steps.splice(index, 1)
    action.steps.splice(index - 1, 0, step)
}
</script>
<style scoped>
.actions-panel {
    display: grid;
    gap: 20px;
}

.heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.heading {
    gap: 12px;
    flex-wrap: wrap;
}

.heading .el-select {
    width: 330px;
    max-width: 100%;
}

.spaced {
    margin-top: 12px;
}

</style>
