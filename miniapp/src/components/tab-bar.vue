<template>
  <view class="tabbar">
    <view v-for="item in items" :key="item.id" :class="['item', current === item.id ? 'on' : '']" @click="go(item.path)">
      <view class="icon">{{ item.mark }}</view>
      <text class="label">{{ item.label }}</text>
    </view>
  </view>
</template>

<script setup lang="ts">
defineProps<{ current: "home" | "replay" | "invest" | "reviews" | "me" }>();

const items = [
  { id: "home", label: "首页", mark: "首", path: "/pages/home/index" },
  { id: "replay", label: "回放", mark: "回", path: "/pages/replay/index" },
  { id: "invest", label: "投资", mark: "投", path: "/pages/invest/index" },
  { id: "reviews", label: "复盘", mark: "复", path: "/pages/reviews/index" },
  { id: "me", label: "我的", mark: "我", path: "/pages/me/index" },
] as const;

function go(path: string) {
  uni.redirectTo({ url: path });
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
.icon {
  width: 56rpx;
  height: 44rpx;
  border-radius: 999rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 22rpx;
  font-weight: 800;
}
.item.on { color: #1c1833; }
.item.on .icon { background: #ffc72c; }
.label { font-size: 20rpx; font-weight: 800; }
</style>
