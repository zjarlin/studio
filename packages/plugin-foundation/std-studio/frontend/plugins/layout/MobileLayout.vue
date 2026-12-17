<template>
    <div class="mobile-layout">
        <slot />
    </div>
</template>

<style scoped>
.mobile-layout {
    width: 100%;
    height: 100dvh;
    padding: 0 16px;
    box-sizing: border-box;
}

.mobile-layout :deep(#page) {
    padding: 0;
    height: 100%;
}

/* Contribution 的挂载容器默认 height:auto，会截断百分比高度链 */
.mobile-layout :deep(#page > div) {
    height: 100%;
}
</style>
