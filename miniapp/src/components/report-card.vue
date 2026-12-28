<template>
  <view class="card" @click="$emit('open')">
    <view class="main">
      <view class="head">
        <DayTile :at="item.cutoffAt" />
        <view class="who">
          <text class="name">{{ nameOf(item.symbol) }}</text>
          <text class="meta">清仓于 {{ stamp(item.cutoffAt) }}</text>
        </view>
      </view>
      <view class="status">
        <StatusPill :status="item.status" />
      </view>
      <text v-if="pnl !== null" :class="['pnl', 'figure', toneClass(pnl)]">{{ yuan(pnl, true) }}</text>
      <text v-else class="wait">{{ item.status === 'FAILED' ? '核算没有通过，这份报告不展示数字' : '数值还在核算中' }}</text>
      <text v-if="pnl !== null" class="meta">本轮收益</text>
    </view>
    <view class="side">
      <text class="quote">{{ startText }}</text>
      <view class="foot">
        <text class="hint">打开报告、证据和仓位对照</text>
        <text class="go">复盘 →</text>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed } from "vue";
import DayTile from "./day-tile.vue";
import StatusPill from "./status-pill.vue";
import type { ArchiveItem } from "../lib/api";
import { nameOf, stamp, toneClass, yuan } from "../lib/format";

const props = defineProps<{ item: ArchiveItem }>();
defineEmits<{ open: [] }>();

const pnl = computed(() => (props.item.status === "FAILED" ? null : props.item.realizedMills));
const startText = computed(() => "开局 " + stamp(props.item.startAt));
</script>

<style>
.card {
  overflow: hidden;
  margin-top: 24rpx;
  border-radius: 28rpx;
  background: #ffffff;
}
.main { padding: 32rpx; }
.head { display: flex; align-items: center; gap: 18rpx; }
.who { min-width: 0; }
.name { display: block; font-size: 30rpx; font-weight: 800; }
.status { margin-top: 24rpx; }
.pnl { display: block; margin-top: 24rpx; font-size: 72rpx; }
.wait { display: block; margin-top: 24rpx; font-size: 30rpx; font-weight: 800; }
.side {
  padding: 28rpx 32rpx 32rpx;
  background: rgb(238 241 255 / 0.7);
}
.quote { display: block; color: #4a4563; font-size: 26rpx; }
.foot {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16rpx;
  margin-top: 28rpx;
}
.hint { color: #4a4563; font-size: 24rpx; }
.go {
  flex-shrink: 0;
  padding: 12rpx 24rpx;
  border-radius: 999rpx;
  background: #1c1833;
  color: #ffffff;
  font-size: 24rpx;
  font-weight: 800;
}
</style>
