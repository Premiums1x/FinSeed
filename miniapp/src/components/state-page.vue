<template>
  <view class="state">
    <Sprout :size="180" :sway="busy" />
    <text class="title">{{ title }}</text>
    <text v-if="detail" class="detail">{{ detail }}</text>
    <slot />
  </view>
</template>

<script setup lang="ts">
import Sprout from "./sprout.vue";
defineProps<{ title: string; detail?: string; busy?: boolean }>();
</script>

<style>
.state {
  min-height: 60vh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 48rpx 24rpx;
  text-align: center;
}
.title { display: block; margin-top: 28rpx; font-size: 40rpx; font-weight: 900; }
.detail { display: block; margin-top: 12rpx; color: #4a4563; }
</style>
