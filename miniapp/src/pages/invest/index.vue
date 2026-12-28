<template>
  <view class="page">
    <NavBar />
    <text class="display">自由投资</text>

    <StatePage v-if="phase === 'loading'" title="正在打开行情…" busy />
    <StatePage v-else-if="phase === 'error'" title="暂时读不到行情" :detail="error">
      <button class="btn" @click="load">重新读取</button>
    </StatePage>
    <view v-else-if="state">
      <view v-if="state.account" class="asset">
        <text class="meta">模拟总资产</text>
        <text class="total figure">{{ yuan(state.account.totalMills) }}</text>
        <text :class="['figure', toneClass(state.account.pnlMills)]">{{ yuan(state.account.pnlMills, true) }}</text>
        <button class="btn ink" @click="goPortfolio">我的资产</button>
      </view>
      <button v-else class="btn wide" @click="open">用历史样本练习</button>
      <view v-for="quote in state.market.quotes" :key="quote.symbol" class="card" @click="openQuote(quote.symbol)">
        <view class="row">
          <view>
            <text class="name">{{ quote.name }}</text>
            <text class="meta">{{ quote.symbol }}</text>
          </view>
          <view class="right">
            <text class="price figure">{{ formatPrice(quote) }}</text>
            <text :class="['figure', toneClass(quote.lastMills - quote.previousCloseMills)]">{{ change(quote) }}</text>
          </view>
        </view>
      </view>
    </view>
    <TabBar current="invest" />
  </view>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { onPullDownRefresh, onShow } from "@dcloudio/uni-app";
import NavBar from "../../components/nav-bar.vue";
import TabBar from "../../components/tab-bar.vue";
import StatePage from "../../components/state-page.vue";
import { api, ApiError, newCommand, type InvestQuote, type InvestState } from "../../lib/api";
import { toneClass, yuan } from "../../lib/format";
import { store } from "../../lib/store";

const state = ref<InvestState | null>(null);
const phase = ref<"loading" | "ready" | "error">("loading");
const error = ref("");

const formatPrice = (quote: InvestQuote) => (quote.lastMills / 1000).toFixed(quote.kind === "ETF" ? 3 : 2);
const change = (quote: InvestQuote) => {
  const diff = quote.lastMills - quote.previousCloseMills;
  return (diff > 0 ? "+" : diff < 0 ? "−" : "") + (Math.abs(diff) / 1000).toFixed(quote.kind === "ETF" ? 3 : 2);
};

async function load() {
  phase.value = "loading";
  try {
    const id = store.accountId();
    state.value = id ? await api.investAccount(id).catch(async (e) => {
      if (e instanceof ApiError && e.status === 404) {
        store.setAccountId(null);
        return api.investMarket();
      }
      throw e;
    }) : await api.investMarket();
    phase.value = "ready";
  } catch (e) {
    phase.value = "error";
    error.value = e instanceof ApiError ? e.message : "行情服务没有正常响应";
  } finally {
    uni.stopPullDownRefresh();
  }
}

async function open() {
  try {
    const next = await api.investOpen(newCommand());
    if (next.account) store.setAccountId(next.account.id);
    state.value = next;
  } catch (e) {
    uni.showToast({ title: e instanceof ApiError ? e.message : "开户失败", icon: "none" });
  }
}

function openQuote(symbol: string) {
  uni.navigateTo({ url: "/pages/quote/index?symbol=" + encodeURIComponent(symbol) });
}
function goPortfolio() {
  uni.navigateTo({ url: "/pages/portfolio/index" });
}

onShow(() => load());
onPullDownRefresh(() => load());
</script>

<style>
.asset, .card {
  margin-top: 20rpx;
  padding: 28rpx;
  border-radius: 28rpx;
  background: #ffffff;
}
.total { display: block; margin: 8rpx 0; font-size: 56rpx; }
.wide { width: 100% !important; }
.row { display: flex; justify-content: space-between; gap: 16rpx; }
.name { display: block; font-size: 32rpx; font-weight: 800; }
.right { text-align: right; }
.price { display: block; font-size: 36rpx; }
</style>
