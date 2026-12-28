<template>
  <view class="page inner">
    <NavBar title="行情" back />
    <StatePage v-if="phase === 'loading'" title="正在打开行情…" busy />
    <StatePage v-else-if="phase === 'error'" title="暂时读不到这只行情" :detail="error">
      <button class="btn" @click="load">重新读取</button>
    </StatePage>
    <view v-else-if="quote">
      <text class="display">{{ quote.name }}</text>
      <text class="price figure">{{ (quote.lastMills / 1000).toFixed(quote.kind === 'ETF' ? 3 : 2) }}</text>
      <text class="meta">{{ quote.symbol }} · {{ state?.market.status === 'OPEN' ? '可以买卖' : '当前只读' }}</text>
      <view class="paper">
        <text class="meta">现金 {{ state?.account ? yuan(state.account.cashMills) : '尚未开户' }}</text>
        <text class="meta">持有 {{ held }} {{ quote.unit }}</text>
        <input class="input" type="number" v-model="qty" placeholder="数量" />
        <view class="actions">
          <button class="btn" :disabled="!canTrade" @click="trade('BUY')">买入</button>
          <button class="btn ink" :disabled="!canTrade || !held" @click="trade('SELL')">卖出</button>
        </view>
        <button v-if="state?.account && state.market.mode === 'SAMPLE'" class="btn ghost" @click="next">更新报价</button>
        <text v-if="notice" class="notice">{{ notice }}</text>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { onLoad } from "@dcloudio/uni-app";
import NavBar from "../../components/nav-bar.vue";
import StatePage from "../../components/state-page.vue";
import { api, ApiError, newCommand, type InvestQuote, type InvestState } from "../../lib/api";
import { yuan } from "../../lib/format";
import { store } from "../../lib/store";

const symbol = ref("");
const state = ref<InvestState | null>(null);
const qty = ref("10");
const phase = ref<"loading" | "ready" | "error">("loading");
const error = ref("");
const notice = ref("");
const busy = ref(false);

const quote = computed(() => state.value?.market.quotes.find((item) => item.symbol === symbol.value) ?? null);
const held = computed(() => state.value?.account?.positions.find((item) => item.symbol === symbol.value)?.quantity ?? 0);
const canTrade = computed(() => !!state.value?.account && state.value.market.status === "OPEN" && !busy.value);

async function load() {
  phase.value = "loading";
  try {
    const id = store.accountId();
    state.value = id ? await api.investAccount(id) : await api.investMarket();
    phase.value = "ready";
  } catch (e) {
    phase.value = "error";
    error.value = e instanceof ApiError ? e.message : "行情服务没有正常响应";
  }
}

async function trade(side: "BUY" | "SELL") {
  if (!state.value?.account || !quote.value || busy.value) return;
  const quantity = Number(qty.value);
  if (!Number.isInteger(quantity) || quantity < 1) {
    notice.value = "数量请填正整数";
    return;
  }
  busy.value = true;
  notice.value = "";
  try {
    state.value = await api.investOrder(state.value.account.id, {
      commandId: newCommand(),
      expectedVersion: state.value.account.version,
      symbol: symbol.value,
      side,
      quantity,
      quoteId: quote.value.id,
    });
    notice.value = "已成交";
  } catch (e) {
    notice.value = e instanceof ApiError ? e.message : "下单失败";
    await load();
  } finally {
    busy.value = false;
  }
}

async function next() {
  if (!state.value?.account || busy.value) return;
  busy.value = true;
  try {
    state.value = await api.investNext(state.value.account.id, state.value.account.version, newCommand());
  } catch (e) {
    notice.value = e instanceof ApiError ? e.message : "更新报价失败";
  } finally {
    busy.value = false;
  }
}

onLoad((query) => {
  symbol.value = String(query?.symbol || "600519");
  load();
});
</script>

<style>
.price { display: block; margin-top: 12rpx; font-size: 64rpx; }
.paper { margin-top: 24rpx; padding: 28rpx; border-radius: 28rpx; background: #ffffff; }
.input { margin-top: 16rpx; padding: 16rpx 20rpx; border-radius: 16rpx; background: #edeff9; }
.actions { display: flex; gap: 16rpx; margin-top: 16rpx; }
.actions .btn { flex: 1; margin-top: 0 !important; }
.btn.ghost { background: #edeff9; }
.notice { display: block; margin-top: 16rpx; color: #8a5300; }
</style>
