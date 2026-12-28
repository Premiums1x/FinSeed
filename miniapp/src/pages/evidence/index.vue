<template>
  <view class="page inner">
    <NavBar title="成交证据" back />
    <text class="display">成交当时的行情</text>
    <view class="tabs">
      <button :class="['tab', view === 'decision' ? 'on' : '']" @click="view = 'decision'">决策时看到的</button>
      <button :class="['tab', view === 'anchor' ? 'on' : '']" @click="view = 'anchor'">成交时发生的</button>
    </view>
    <StatePage v-if="phase === 'loading'" title="正在打开当时的行情…" busy />
    <StatePage v-else-if="phase === 'error'" title="证据窗口读取失败" :detail="error">
      <button class="btn" @click="load">重新读取</button>
    </StatePage>
    <view v-else>
      <text class="lead">{{ view === "decision" ? "只显示下单前已经看到的 K 线。" : "行情截止到成交所在的 K 线。" }}</text>
      <text class="cutoff">截至 {{ stamp(cutoff) }}</text>
      <KlineChart :bars="visible" />
      <view class="paper">
        <view v-for="bar in visible" :key="bar.at" class="bar">
          <view>
            <text class="bar-time">{{ stamp(bar.at) }}</text>
            <text class="meta">开 {{ price(bar.openMills) }}　高 {{ price(bar.highMills) }}</text>
          </view>
          <view class="bar-right">
            <text :class="['bar-close', 'figure', bar.closeMills >= bar.openMills ? 'up' : 'down']">{{ price(bar.closeMills) }}</text>
            <text class="meta">低 {{ price(bar.lowMills) }}</text>
          </view>
        </view>
      </view>
      <text class="foot">证据窗口只读，不会推进回放时间，也不会改变现金、持仓或交易版本。</text>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { onLoad } from "@dcloudio/uni-app";
import NavBar from "../../components/nav-bar.vue";
import StatePage from "../../components/state-page.vue";
import KlineChart from "../../components/kline-chart.vue";
import { api, ApiError, type FillContext } from "../../lib/api";
import { price, stamp } from "../../lib/format";

const sessionId = ref("");
const fillId = ref("");
const decisionAt = ref("");
const anchorAt = ref("");
const view = ref<"decision" | "anchor">("decision");
const context = ref<FillContext | null>(null);
const phase = ref<"loading" | "ready" | "error">("loading");
const error = ref("");

const cutoff = computed(() => (view.value === "decision" ? decisionAt.value : anchorAt.value));
const visible = computed(() => {
  const bars = context.value?.bars ?? [];
  const end = cutoff.value;
  return bars.filter((bar) => bar.at <= end).slice(-24);
});

async function load() {
  phase.value = "loading";
  try {
    context.value = await api.getContext(sessionId.value, fillId.value);
    decisionAt.value = context.value.decisionAt;
    anchorAt.value = context.value.anchorAt;
    phase.value = "ready";
  } catch (e) {
    phase.value = "error";
    error.value = e instanceof ApiError ? e.message : "证据窗口读取失败";
  }
}

onLoad((query) => {
  sessionId.value = String(query?.sessionId || "");
  fillId.value = String(query?.fillId || "");
  load();
});
</script>

<style>
.tabs {
  display: flex;
  gap: 12rpx;
  margin-top: 28rpx;
  padding: 8rpx;
  border-radius: 999rpx;
  background: #ffffff;
}
.tab {
  flex: 1;
  padding: 16rpx 0;
  border-radius: 999rpx;
  text-align: center;
  color: #4a4563;
  font-weight: 800;
}
.tab.on { background: #1c1833; color: #ffffff; }
.cutoff { display: block; margin-top: 16rpx; font-weight: 800; }
.paper {
  margin-top: 20rpx;
  padding: 8rpx 28rpx;
  border-radius: 28rpx;
  background: #ffffff;
}
.bar {
  display: flex;
  justify-content: space-between;
  gap: 16rpx;
  padding: 20rpx 0;
  border-top: 1px solid #dee0ee;
}
.bar:first-of-type { border-top: none; }
.bar-time { display: block; font-weight: 800; }
.bar-right { text-align: right; }
.bar-close { display: block; font-size: 32rpx; }
.foot { display: block; margin-top: 24rpx; color: #4a4563; font-size: 24rpx; }
</style>
