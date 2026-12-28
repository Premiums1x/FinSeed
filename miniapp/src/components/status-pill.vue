<template>
  <view :class="['pill', tone]">
    <view class="dot"></view>
    <text>{{ STATUS[status] || status }}</text>
  </view>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { STATUS } from "../lib/format";

const props = defineProps<{ status: string }>();
const tone = computed(() => {
  if (props.status === "READY") return "ready";
  if (props.status === "DEGRADED") return "degraded";
  if (props.status === "FAILED") return "failed";
  if (props.status === "PROCESSING") return "processing";
  return "pending";
});
</script>

<style>
.pill {
  display: inline-flex;
  align-items: center;
  gap: 8rpx;
  padding: 6rpx 16rpx;
  border-radius: 999rpx;
  font-size: 22rpx;
  font-weight: 800;
}
.dot { width: 10rpx; height: 10rpx; border-radius: 50%; background: currentColor; }
.pending { background: #edeff9; color: #4a4563; }
.processing { background: #eef1ff; color: #3d50e6; }
.ready { background: #1c1833; color: #ffffff; }
.degraded { background: #ffc72c; color: #1c1833; }
.failed { background: rgb(212 47 43 / 0.15); color: #d42f2b; }
</style>
