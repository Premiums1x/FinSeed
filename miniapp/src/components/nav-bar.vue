<template>
  <view class="nav" :class="{ dark }" :style="{ paddingTop: statusBar + 'px' }">
    <view class="bar">
      <view v-if="back" class="back" @click="goBack">
        <text class="back-mark">‹</text>
      </view>
      <view v-else class="brand">
        <Sprout :size="56" />
        <text class="word">FinSeed</text>
      </view>
      <text v-if="back" class="title">{{ title }}</text>
      <view v-if="back" class="slot"></view>
    </view>
  </view>
  <view class="placeholder" :style="{ height: statusBar + 44 + 'px' }"></view>
</template>

<script setup lang="ts">
import Sprout from "./sprout.vue";

withDefaults(defineProps<{ title?: string; back?: boolean; dark?: boolean }>(), {
  title: "FinSeed",
  back: false,
  dark: false,
});

const statusBar = uni.getSystemInfoSync().statusBarHeight || 0;

function goBack() {
  const pages = getCurrentPages();
  if (pages.length > 1) uni.navigateBack();
  else uni.redirectTo({ url: "/pages/reviews/index" });
}
</script>

<style>
.nav {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 20;
  background: #edeff9;
  color: #1c1833;
}
.nav.dark {
  background: #16132a;
  color: #f6f4ff;
}
.bar {
  display: flex;
  align-items: center;
  height: 44px;
  padding: 0 20rpx;
}
.brand { display: flex; align-items: center; gap: 8rpx; }
.word { font-size: 34rpx; font-weight: 800; letter-spacing: -0.03em; }
.back {
  width: 64rpx;
  height: 64rpx;
  display: flex;
  align-items: center;
  justify-content: center;
}
.back-mark { font-size: 52rpx; line-height: 1; font-weight: 500; }
.title { flex: 1; text-align: center; font-size: 30rpx; font-weight: 800; }
.slot { width: 64rpx; }
.placeholder { width: 100%; }
</style>
