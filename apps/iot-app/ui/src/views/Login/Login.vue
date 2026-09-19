<template>
  <div class="login">
    <div class="login-container">
      <div class="login-platform" style="position: relative">
        <img
          class="login-platform-img"
          src="../../assets/imgs/login/platform.png"
          width="100%"
          height="100%"
          alt=""
        />
        <div class="login-qrcode">
          <img src="@/assets/imgs/login/qrcode.png" width="120" height="120" alt="" />
        </div>
      </div>
      <div class="login-box">
        <div class="login-tab-box">
          <div
            class="login-tab"
            :class="{ 'login-tab_act': tab_act === 0 }"
            v-for="item in 3"
            :key="item"
          ></div>
        </div>
        <div class="login-form-plus">
          <!-- 右边的登录界面 -->
          <Transition appear>
            <div
              class="m-auto h-[calc(100%-60px)] w-[100%] flex items-center at-2xl:max-w-500px at-lg:max-w-500px at-md:max-w-500px at-xl:max-w-500px"
            >
              <!-- 账号登录 -->
              <LoginForm class="m-auto h-auto p-20px lt-xl:(rounded-3xl light:bg-white)" />
            </div>
          </Transition>
        </div>
      </div>
    </div>
  </div>
</template>
<script lang="ts" setup>
import { underlineToHump } from '@/utils'

import { useDesign } from '@/hooks/web/useDesign'
import { useAppStore } from '@/store/modules/app'
import { ThemeSwitch } from '@/layout/components/ThemeSwitch'
import { LocaleDropdown } from '@/layout/components/LocaleDropdown'

import {
  LoginForm,
  MobileForm,
  QrCodeForm,
  RegisterForm,
  SSOLoginVue,
  ForgetPasswordForm
} from './components'

defineOptions({ name: 'Login' })

const tab_act = ref(0)

const { t } = useI18n()
const appStore = useAppStore()
const { getPrefixCls } = useDesign()
const prefixCls = getPrefixCls('login')
</script>

<style lang="scss" scoped>
.login {
  width: 100%;
  height: 100%;
  background: url('@/assets/imgs/login/login_back.png');
  background-size: 100% 100%;
  box-sizing: border-box;
}

.login-container {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
}

/* 定义关键帧 */
@keyframes rotate {
  from {
    transform: rotate(0deg);
  }

  to {
    transform: rotate(360deg);
  }
}

.login-platform {
  width: 720px;
  height: 720px;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;

  .login-platform-img {
    animation: rotate 20s linear infinite;

    user-select: none;
    -webkit-user-drag: none;
  }

  .login-qrcode {
    position: absolute;
  }
}

.login-box {
  display: flex;
  align-items: center;
  box-sizing: border-box;
  margin-left: -70px;

  .login-tab-box {
    height: 635px;
    position: relative;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    box-sizing: border-box;

    .login-tab:nth-child(1) {
      width: 173px;
      height: 27.5px;
      background-image: url('@/assets/imgs/login/tab1.png');
      background-size: 100% 100%;
      box-sizing: border-box;
      flex: 1;
    }

    .login-tab:nth-child(2) {
      width: 100px;
      height: 200px;
      margin-left: 90px;
      background-image: url('@/assets/imgs/login/tab2.png');
      background-size: 100% 100%;
      box-sizing: border-box;
      flex: 1;
    }

    .login-tab:nth-child(3) {
      width: 173px;
      height: 217.5px;
      background-image: url('@/assets/imgs/login/tab3.png');
      background-size: 100% 100%;
      box-sizing: border-box;
      flex: 1;
    }

    // .login-tab_act:nth-child(1) {
    //   background-image: url('@/assets/imgs/login/tabAct1.png');
    // }

    /* .login-tab:nth-child(2):hover {
      background-image: url('@/assets/imgs/login/tabAct2.png');
    }

    .login-tab:nth-child(3):hover {
      background-image: url('@/assets/imgs/login/tabAct3.png');
    } */
  }

  .login-form-plus {
    margin-left: -130px;
    width: 860px;
    height: 635px;
    padding-left: 150px;
    background-image: url('@/assets/imgs/login/form.png');
    background-size: 100% 100%;
    box-sizing: border-box;
  }
}

@media (max-width: 768px) {
  .login {
    height: auto;
    min-height: 100dvh;
    overflow-x: hidden;
    background-position: center;
    background-size: cover;
  }

  .login-container {
    min-height: 100dvh;
    padding: 24px 16px;
  }

  .login-platform,
  .login-box .login-tab-box {
    display: none;
  }

  .login-box {
    width: 100%;
    margin-left: 0;

    .login-form-plus {
      width: 100%;
      max-width: 440px;
      height: min(635px, calc(100dvh - 48px));
      min-height: 520px;
      padding-left: 0;
      margin-left: 0;
      background-position: center;
    }
  }
}
</style>

<style lang="scss" scoped>
$prefix-cls: #{$namespace}-login;

.#{$prefix-cls} {
  overflow: auto;

  &__left {
    &::before {
      position: absolute;
      top: 0;
      left: 0;
      z-index: -1;
      width: 100%;
      height: 100%;
      background-image: url('@/assets/svgs/login-bg.svg');
      background-position: center;
      background-repeat: no-repeat;
      content: '';
    }
  }
}
</style>

<style lang="scss">
.dark .login-form {
  .el-divider__text {
    background-color: var(--login-bg-color);
  }

  .el-card {
    background-color: var(--login-bg-color);
  }
}
</style>
