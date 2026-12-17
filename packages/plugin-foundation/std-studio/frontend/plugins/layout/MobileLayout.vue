<template>
    <div class="mobile-layout">
        <slot />
    </div>
</template>

<style scoped>
.mobile-layout {
    width: 100%;
    height: 100vh;
    padding: 0 16px;
}

.mobile-layout :deep(#page) {
    padding: 0;
}
</style>
