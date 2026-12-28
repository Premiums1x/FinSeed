<template>
  <view class="tabbar">
    <view :class="['item', current === 'reviews' ? 'on' : '']" @click="go('reviews')">
      <image class="icon-img" :src="current === 'reviews' ? '/static/tab-reviews-on.png' : '/static/tab-reviews.png'" mode="aspectFit" />
      <text class="label">复盘</text>
    </view>
    <view :class="['item', current === 'me' ? 'on' : '']" @click="go('me')">
      <image class="icon-img" :src="current === 'me' ? '/static/tab-me-on.png' : '/static/tab-me.png'" mode="aspectFit" />
      <text class="label">我的</text>
    </view>
  </view>
</template>

<script setup lang="ts">
defineProps<{ current: "reviews" | "me" }>();

function go(page: "reviews" | "me") {
  uni.redirectTo({ url: page === "reviews" ? "/pages/reviews/index" : "/pages/me/index" });
}
</script>

<style>
.tabbar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 30;
  display: flex;
  background: #ffffff;
  padding-bottom: env(safe-area-inset-bottom);
  box-shadow: 0 -1px 0 #dee0ee;
}
.item {
  flex: 1;
  height: 112rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4rpx;
  color: #4a4563;
}
.icon-img {
  width: 88rpx;
  height: 52rpx;
  padding: 8rpx 0;
  border-radius: 999rpx;
  box-sizing: border-box;
}
.item.on { color: #1c1833; }
.item.on .icon-img { background: #ffc72c; }
.label { font-size: 20rpx; font-weight: 800; }
</style>
