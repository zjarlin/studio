<template>
    <section class="wizard" :aria-label="t('iotAssembly.addConnection')">
        <UiSteps :active="stage === 'saved' ? 3 : stage === 'review' ? 2 : step" simple>
            <UiStep :title="t('iotSetup.chooseComponent')" /><UiStep :title="t('iotSetup.parameters')" />
            <UiStep :title="t('iotSetup.save')" /><UiStep :title="t('iotSetup.verify')" />
        </UiSteps>
        <UiAlert v-if="failure" :title="failure" type="error" :closable="false" />
        <template v-if="stage === 'configure' && step === 0">
            <UiForm label-position="top"><UiFormItem :label="t('iotSetup.selectComponent')">
                    <UiSelect v-model="slot" :aria-label="t('iotSetup.selectComponent')"
                        @change="connection = undefined">
                        <UiOption v-for="item in slots" :key="item.slot" :value="item.slot"
                            :label="item.title || item.slot" />
                    </UiSelect> </UiFormItem></UiForm>
            <UiAlert v-if="target && !driver" :title="t('iotSetup.missingDriver')" type="error" :closable="false" />
            <UiAlert v-else-if="!slots.length" :title="t('iotSetup.componentRequired')" type="warning"
                :closable="false" />
            <UiDescriptions v-if="target && driver" :column="1" border>
                <UiDescriptionsItem :label="t('iotSetup.protocolFromComponent')">{{
                    driver.name
                    }}</UiDescriptionsItem>
                <UiDescriptionsItem :label="t('iotSetup.mapping')">{{
                    t('iotSetup.mappingOnAccess')
                    }}</UiDescriptionsItem>
            </UiDescriptions>
        </template>
        <template v-else-if="stage === 'configure' && connection">
            <UiRadioGroup v-model="mode" :aria-label="t('iotSetup.connectionMode')">
                <UiRadioButton value="new">{{ t('iotSetup.createConnection') }}</UiRadioButton>
                <UiRadioButton value="existing" :disabled="!compatible.length">{{
                    t('iotSetup.useExisting')
                    }}</UiRadioButton>
            </UiRadioGroup>
            <template v-if="mode === 'existing'">
                <UiSelect v-model="sharedId" :aria-label="t('iotSetup.useExisting')"><UiOption
                        v-for="item in compatible" :key="item.id" :value="item.id!" :label="item.name" /></UiSelect>
                <UiAlert :title="t('iotAssembly.sharedConnectionWarning')" type="warning" :closable="false" />
            </template>
            <ConnectionEditor v-else v-model="connection" :drivers="drivers" variant="setup" protocol-mode="fixed" />
        </template>
        <template v-else-if="stage === 'review'">
            <UiDescriptions :column="1" border>
                <UiDescriptionsItem :label="t('iotSetup.component')">{{
                    target?.title
                    }}</UiDescriptionsItem>
                <UiDescriptionsItem :label="t('iotAssembly.protocol')">{{
                    driver?.name
                    }}</UiDescriptionsItem>
                <UiDescriptionsItem :label="t('iotAssembly.connectionName')">{{
                    selectedConnection?.name
                    }}</UiDescriptionsItem>
            </UiDescriptions>
            <UiAlert :title="t('iotSetup.pendingSave')" type="info" :closable="false" />
        </template>
        <slot v-else name="verification" :driver="driver" :slot="slot" />
        <footer>
            <UiButton @click="emit('cancel')">{{
                t(stage === 'saved' ? 'iotSetup.done' : 'iotSetup.cancel')
                }}</UiButton>
            <UiButton v-if="stage === 'configure' && step === 1" @click="step = 0">{{
                t('iotSetup.previous')
                }}</UiButton>
            <UiButton v-if="stage === 'configure'" type="primary" :disabled="!driver" @click="next">{{
                t('iotSetup.next')
                }}</UiButton>
        </footer>
    </section>
</template>
<script setup lang="ts">
import { UiAlert, UiForm, UiFormItem, UiSelect, UiOption, UiDescriptions, UiDescriptionsItem, UiRadioGroup, UiRadioButton, UiButton, UiSteps, UiStep } from '@zjarlin/ui-overlay'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ConnectionSlot } from '../access/useConnectionSetup.ts'
import type { ConnectionConfiguration, DriverDescriptor } from '../shared/types.ts'
import ConnectionEditor from './ConnectionEditor.vue'
import { connectionDraft, validConnectionAddress } from './connectionEndpoint.ts'
const props = defineProps<{
    slots: ConnectionSlot[]
    drivers: DriverDescriptor[]
    existing: ConnectionConfiguration[]
    stage: 'configure' | 'review' | 'saved'
}>()
const emit = defineEmits<{
    configure: [slot: string, connection: ConnectionConfiguration]
    cancel: []
}>()
const { t } = useI18n()
const step = ref(0)
const slot = ref('')
const mode = ref<'new' | 'existing'>('new')
const sharedId = ref('')
const connection = ref<ConnectionConfiguration>()
const failure = ref('')
const target = computed(() => props.slots.find((item) => item.slot === slot.value))
const driver = computed(() =>
    props.drivers.find((item) => item.driverId === target.value?.protocol?.driverId)
)
const compatible = computed(() =>
    props.existing.filter(
        (item) => item.driverId === driver.value?.driverId && item.protocolCode === driver.value?.code
    )
)
/** 这条协议只能走串口（`transports: ['serial']`）：校验文案与可填字段都按串口算。 */
const serialDriver = computed(() => {
    const declared = driver.value?.transports?.filter((item) => item !== 'test') ?? []
    return declared.length > 0 && declared.includes('serial') && !declared.some((item) => item !== 'serial')
})
const selectedConnection = computed(() =>
    mode.value === 'existing'
        ? compatible.value.find((item) => item.id === sharedId.value)
        : connection.value
)
function next() {
    failure.value = ''
    if (!target.value || !driver.value) return
    if (step.value === 0) {
        connection.value ||= {
            id: `draft:${crypto.randomUUID()}`,
            name: target.value.title || slot.value,
            driverId: driver.value.driverId,
            protocolCode: driver.value.code,
            connectionString: connectionDraft(driver.value),
            timeoutMillis: 5000,
            intervalMillis: 5000,
            enabled: true
        }
        step.value = 1
        return
    }
    const value = selectedConnection.value
    if (
        !value?.name.trim() ||
        !value.connectionString.trim() ||
        !validConnectionAddress(value.connectionString)
    ) {
        // 串口驱动（DL/T 645、CJ/T 188）没有主机和端口，照搬网络那句会让人在那张表单里
        // 找一个不存在的字段：`dlt645://` 就是因为「说缺 IP、又没有设备名输入框」卡住的。
        failure.value = t(
            serialDriver.value
                ? 'iotAssembly.invalidSerialEndpoint'
                : 'iotAssembly.invalidEndpoint'
        )
        return
    }
    emit('configure', slot.value, JSON.parse(JSON.stringify(value)))
}
</script>
<style scoped>
.wizard {
    display: grid;
    gap: 20px;
    padding: 20px;
    border: 1px solid var(--el-border-color);
    border-radius: 8px;
    background: var(--el-bg-color);
}

.el-select {
    width: min(100%, 480px);
}

footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
}

@media (max-width: 680px) {
    .wizard {
        padding: 12px;
    }

    .el-steps {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
    }
}
</style>
