<!-- 机型与成套清单：设备选一个机型（钢化炉/均质炉/高压釜），把它的成套清单整份套到本设备。 -->
<template>
    <section v-if="context.kind === 'device' && config" class="product-panel">
        <div class="heading">
            <strong>{{ t('iotSetup.deviceModel') }}</strong>
            <span class="hint">{{ t('iotSetup.deviceModelHint') }}</span>
        </div>
        <div class="row">
            <el-select
                v-model="config.productId"
                filterable
                clearable
                :placeholder="t('iotSetup.deviceModelPlaceholder')"
                class="product-select"
            >
                <el-option
                    v-for="product in products"
                    :key="product.id"
                    :value="String(product.id)"
                    :label="product.name"
                />
            </el-select>
            <el-button
                :disabled="!config.productId"
                :loading="applying"
                :icon="MagicStick"
                @click="applyProduct"
                >{{ t('iotSetup.applyBillOfMaterials') }}</el-button
            >
        </div>
    </section>
</template>
<script setup lang="ts">
import { MagicStick } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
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
        await ElMessageBox.confirm(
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
        ElMessage.success(t('iotSetup.billOfMaterialsApplied'))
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
