<template>
  <view class="page inner">
    <NavBar title="我的资产" back />
    <StatePage v-if="phase === 'loading'" title="正在打开资产…" busy />
    <StatePage v-else-if="phase === 'error'" title="暂时读不到资产" :detail="error">
      <button class="btn" @click="load">重新读取</button>
    </StatePage>
    <view v-else-if="account">
      <text class="display">模拟总资产</text>
      <text class="total figure">{{ yuan(account.totalMills) }}</text>
      <text :class="['figure', toneClass(account.pnlMills)]">累计 {{ yuan(account.pnlMills, true) }}</text>
      <view class="paper">
        <text class="name">持仓</text>
        <text v-if="!account.positions.length" class="meta">当前空仓。</text>
        <view v-for="item in account.positions" :key="item.symbol" class="row">
          <text>{{ item.symbol }} · {{ item.quantity }}</text>
          <text :class="toneClass(item.unrealizedMills)">{{ yuan(item.unrealizedMills, true) }}</text>
        </view>
      </view>
      <view class="paper">
        <text class="name">成交</text>
        <text v-if="!account.fills.length" class="meta">还没有成交。</text>
        <view v-for="fill in account.fills" :key="fill.id" class="row">
          <text>{{ fill.side === 'BUY' ? '买入' : '卖出' }} {{ fill.quantity }} {{ fill.symbol }}</text>
          <text>{{ yuan(fill.amountMills) }}</text>
        </view>
      </view>
    </view>
    <StatePage v-else title="还没有模拟账户" />
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { onShow } from "@dcloudio/uni-app";
import NavBar from "../../components/nav-bar.vue";
import StatePage from "../../components/state-page.vue";
import { api, ApiError, type InvestAccount } from "../../lib/api";
import { toneClass, yuan } from "../../lib/format";
import { store } from "../../lib/store";

const account = ref<InvestAccount | null>(null);
const phase = ref<"loading" | "ready" | "error">("loading");
const error = ref("");
const readyAccount = computed(() => account.value);

async function load() {
  phase.value = "loading";
  try {
    const id = store.accountId();
    account.value = id ? (await api.investAccount(id)).account : null;
    phase.value = "ready";
  } catch (e) {
    phase.value = "error";
    error.value = e instanceof ApiError ? e.message : "资产没有正常响应";
  }
}

onShow(() => load());
</script>

<style>
.total { display: block; margin: 12rpx 0; font-size: 64rpx; }
.paper { margin-top: 20rpx; padding: 28rpx; border-radius: 28rpx; background: #ffffff; }
.name { display: block; font-weight: 800; }
.row { display: flex; justify-content: space-between; padding: 16rpx 0; border-top: 1px solid #dee0ee; }
</style>
