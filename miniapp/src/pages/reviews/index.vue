<template>
  <view class="page">
    <NavBar />
    <text class="display">全部复盘记录</text>

    <view class="chips">
      <button v-for="item in symbols" :key="item.id || 'all-symbols'" :class="['chip', symbol === item.id ? 'on' : '']" @click="setSymbol(item.id)">{{ item.label }}</button>
    </view>
    <view class="chips tight">
      <button v-for="item in statuses" :key="item.id || 'all-status'" :class="['chip', 'what', status === item.id ? 'on' : '']" @click="setStatus(item.id)">{{ item.label }}</button>
    </view>

    <StatePage v-if="phase === 'loading'" title="正在翻找记录…" busy />
    <StatePage v-else-if="phase === 'error'" title="暂时读不到全部记录" :detail="error">
      <button class="btn" @click="load()">重新读取</button>
    </StatePage>
    <StatePage v-else-if="!items.length" title="还没有可以复盘的买卖">
      <button class="btn" @click="goReplay">去历史回放</button>
    </StatePage>
    <view v-else>
      <ReportCard v-for="item in items" :key="item.id" :item="item" @open="open(item)" />
      <view v-if="cursor" class="more">
        <button class="btn" @click="load(cursor)">加载更多</button>
      </view>
    </view>
    <TabBar current="reviews" />
  </view>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { onPullDownRefresh, onShow } from "@dcloudio/uni-app";
import NavBar from "../../components/nav-bar.vue";
import TabBar from "../../components/tab-bar.vue";
import StatePage from "../../components/state-page.vue";
import ReportCard from "../../components/report-card.vue";
import { api, ApiError, type ArchiveItem } from "../../lib/api";

const symbols = [
  { id: "", label: "全部标的" },
  { id: "600519", label: "贵州茅台" },
  { id: "510300", label: "沪深300ETF" },
];
const statuses = [
  { id: "", label: "全部状态" },
  { id: "READY", label: "已完成" },
  { id: "DEGRADED", label: "仅数值" },
  { id: "FAILED", label: "核算失败" },
];

const items = ref<ArchiveItem[]>([]);
const cursor = ref<string | null>(null);
const phase = ref<"loading" | "ready" | "error">("loading");
const error = ref("");
const symbol = ref("");
const status = ref("");

async function load(next?: string) {
  if (!next) phase.value = "loading";
  try {
    const page = await api.listReports({ cursor: next, symbol: symbol.value, status: status.value });
    items.value = next ? [...items.value, ...page.items] : page.items;
    cursor.value = page.nextCursor;
    phase.value = "ready";
  } catch (e) {
    phase.value = "error";
    error.value = e instanceof ApiError ? e.message : "报告服务没有正常响应";
  } finally {
    uni.stopPullDownRefresh();
  }
}

function setSymbol(next: string) {
  symbol.value = next;
  load();
}

function setStatus(next: string) {
  status.value = next;
  load();
}

function open(item: ArchiveItem) {
  uni.navigateTo({ url: `/pages/detail/index?id=${encodeURIComponent(item.id)}` });
}

function goReplay() {
  uni.redirectTo({ url: "/pages/replay/index" });
}

onShow(() => load());
onPullDownRefresh(() => load());
</script>

<style>
.chips.tight { margin-top: 12rpx; }
</style>
