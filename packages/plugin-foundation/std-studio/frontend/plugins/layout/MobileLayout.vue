<template>
    <div class="mobile-layout">
        <slot />
    </div>
</template>

<style scoped>
.mobile-layout {
    width: 100%;
    height: 100vh;
}

.mobile-layout :deep(#page) {
    padding: 0;
}
</style>
