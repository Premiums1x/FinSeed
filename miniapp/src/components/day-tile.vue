<template>
  <view class="tile">
    <text class="month">{{ month }}月</text>
    <text class="day">{{ day }}</text>
  </view>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { parts } from "../lib/format";

const props = defineProps<{ at: string }>();
const month = computed(() => parts(props.at).m);
const day = computed(() => parts(props.at).d);
</script>

<style>
.tile {
  width: 84rpx;
  overflow: hidden;
  border-radius: 14rpx;
  background: #ffffff;
  text-align: center;
  box-shadow: 0 0 0 1px rgb(28 24 51 / 0.1);
}
.month {
  display: block;
  background: #1c1833;
  color: #ffffff;
  font-size: 20rpx;
  font-weight: 700;
  line-height: 32rpx;
}
.day {
  display: block;
  padding: 8rpx 0 10rpx;
  font-size: 40rpx;
  font-weight: 900;
  color: #1c1833;
  line-height: 1;
  letter-spacing: -0.04em;
}
</style>
