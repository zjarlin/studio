<!-- 机型与成套清单：设备选一个机型（钢化炉/均质炉/高压釜），把它的成套清单整份套到本设备。 -->
<template>
    <section v-if="context.kind === 'device' && config" class="product-panel">
        <div class="heading">
            <strong>{{ t('iotSetup.deviceModel') }}</strong>
            <span class="hint">{{ t('iotSetup.deviceModelHint') }}</span>
        </div>
        <div class="row">
            <UiSelect
                v-model="config.productId"
                filterable
                clearable
                :placeholder="t('iotSetup.deviceModelPlaceholder')"
                class="product-select"
            >
                <UiOption
                    v-for="product in products"
                    :key="product.id"
                    :value="String(product.id)"
                    :label="product.name"
                />
            </UiSelect>
            <UiButton
                :disabled="!config.productId"
                :loading="applying"
                :icon="'ep:magic-stick'"
                @click="applyProduct"
                >{{ t('iotSetup.applyBillOfMaterials') }}</UiButton
            >
        </div>
    </section>
</template>
<script setup lang="ts">
import { UiMessage, UiMessageBox, UiSelect, UiOption, UiButton } from '@zjarlin/ui-overlay'
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ProductOptionView } from '../../../../../shared/assembly.ts'
import type { AssemblyContext } from '../shared/useAssembly.ts'
const props = defineProps<{ context: AssemblyContext }>()
const { t } = useI18n()
const config = computed(() => props.context.configuration.value)
const products = ref<ProductOptionView[]>([])
const applying = ref(false)
onMounted(async () => {
    products.value = await props.context.productOptions()
})
async function applyProduct() {
    if (!config.value?.productId) return
    try {
        await UiMessageBox.confirm(
            t('iotSetup.applyBillOfMaterialsConfirm'),
            t('iotSetup.applyBillOfMaterials'),
            { type: 'warning' }
        )
    } catch {
        return
    }
    applying.value = true
    try {
        await props.context.applyProduct(config.value.productId)
        UiMessage.success(t('iotSetup.billOfMaterialsApplied'))
    } finally {
        applying.value = false
    }
}
</script>
<style scoped>
.product-panel {
    display: grid;
    gap: 12px;
    padding: 16px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 12px;
}

.hint {
    font-size: 12px;
    color: var(--el-text-color-secondary);
}

.heading,
.row {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
}

.heading {
    align-items: baseline;
}

.product-select {
    width: 320px;
    max-width: 100%;
}
</style>
