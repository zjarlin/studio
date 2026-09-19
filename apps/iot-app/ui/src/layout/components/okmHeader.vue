<template>
    <div class='okmHeader'>
        <header>
            <div class="time">
                <span>ss</span>
            </div>
            <div class="OccupySpace"></div>
            <div class="user">
                <span>ss</span>
            </div>
        </header>
    </div>
</template>

<script setup lang='ts'>



onMounted(() => {



})

</script>

<style lang="scss" scoped>
.okmHeader{
    width: 100%;
    height: 100px;
    background: url('/UI/titleBack.png') no-repeat;
    background-size: 100% 100%;
    box-sizing: border-box;

}
header {
    margin: 0 auto;
    width: 94%;
    height: 100%;
    display: flex;
    align-items: center;
    box-sizing: border-box;
    .time{
        flex: 1;
        border: 1px solid red;
    }
    .OccupySpace{
        flex: 2;
        border: 1px solid blue;
    }
    .user{
        flex: 1;
        border: 1px solid rgb(0, 255, 132);
        display: flex;
        justify-content: flex-end;
    }
}
</style>