<template>
    <!-- 墨-抽屉 -->
    <el-drawer v-model="drawerVisible" :title="title" :direction="direction" :with-header="isHeader" :size="size"
        :close-on-click-modal="closeOnClickModal" :show-close="false" @close="handleClose">

        <!-- 头部插槽 -->
        <template #header="{ close }">
            <h4>{{ title }}</h4>
            <el-button :icon="CloseBold" circle link @click="close"></el-button>
        </template>

        <slot></slot>

        <template #footer>
            <slot v-if="$slots.footer" name="footer">
                <el-button @click="handleCancel">取消</el-button>
                <el-button type="primary" @click="handleConfirm">确定</el-button>
            </slot>
        </template>

    </el-drawer>
</template>

<!-- 墨！满堂兮美人、忽独与余兮目成 -->

<script setup lang='ts'>
import { CloseBold } from '@element-plus/icons-vue'
import { computed } from 'vue'

defineOptions({ name: 'Drawer' })


const props = defineProps({
    modelValue: Boolean,
    title: {
        type: String,
        default: '默认标题'
    },
    size: {
        type: [String, Number],
        default: '25%'
    },
    closeOnClickModal: {
        type: Boolean,
        default: true
    },
    direction: {
        type: String,
        default: 'rtl',
        validator: (value: string) => {
            return ['ltr', 'rtl', 'ttb', 'btt'].includes(value)
        }
    },
    isHeader: {
        type: Boolean,
        default: true
    }

    // 其他可配置属性...
})


const emit = defineEmits(['update:modelValue', 'close', 'confirm', 'cancel'])

const drawerVisible = computed(() => {
    return props.modelValue
});

// 处理关闭事件
const handleClose = () => {
    emit('update:modelValue', false);
    emit('close');
};

// 确认操作
const handleConfirm = () => {
    console.log('我是默认确认操作事件');
    emit('confirm');
    handleClose();
};

// 取消操作
const handleCancel = () => {
    console.log('我是默认取消操作事件');
    emit('cancel');
    handleClose();
};

onMounted(() => {



})

</script>

<style scoped lang="scss">


</style>