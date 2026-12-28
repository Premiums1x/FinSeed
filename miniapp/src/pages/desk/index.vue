<template>
  <view class="page inner night-page">
    <NavBar title="交易台" back dark />
    <StatePage v-if="phase === 'loading'" title="正在翻回那一天…" busy />
    <StatePage v-else-if="phase === 'error'" title="暂时连不上回放服务" :detail="error">
      <button class="btn" @click="load">重新连接</button>
    </StatePage>
    <view v-else-if="snap">
      <view class="head">
        <DayTile :at="snap.currentAt" />
        <view>
          <text class="name">{{ quote?.name }} · {{ stamp(snap.currentAt) }}</text>
          <text class="meta">现金 {{ yuan(snap.account.cashMills) }} · 总资产 {{ yuan(snap.account.totalMills) }}</text>
        </view>
      </view>
      <view class="chips">
        <button v-for="item in snap.quotes" :key="item.symbol" :class="['chip', symbol === item.symbol ? 'on' : '']" @click="symbol = item.symbol">{{ item.name }}</button>
      </view>
      <KlineChart v-if="quote" :bars="quote.bars.slice(-24)" />
      <view class="paper">
        <text class="price figure">{{ price(lastClose) }}</text>
        <text class="meta">{{ position ? '持有 ' + position.quantity + ' ' + (quote?.unit || '') : '当前空仓' }}</text>
        <input class="input" type="number" v-model="qty" placeholder="数量" />
        <view v-if="!position" class="plan">
          <input class="input" v-model="reason" placeholder="买入理由，可不填" />
          <input class="input" type="number" v-model="target" placeholder="计划仓位，几成" />
        </view>
        <view class="actions">
          <button class="btn" :disabled="busy || snap.status === 'FINISHED'" @click="trade('BUY')">买入</button>
          <button class="btn ink" :disabled="busy || !position || snap.status === 'FINISHED'" @click="trade('SELL')">卖出</button>
        </view>
        <view class="actions">
          <button class="btn ghost" :disabled="busy || snap.status === 'FINISHED'" @click="step('BAR')">下一根</button>
          <button class="btn ghost" :disabled="busy || !snap.hasNextDay || snap.status === 'FINISHED'" @click="step('NEXT_DAY')">下一日</button>
        </view>
        <text v-if="notice" class="notice">{{ notice }}</text>
      </view>
      <view class="paper">
        <text class="name">本局成交</text>
        <text v-if="!fills.length" class="meta">还没有成交。</text>
        <view v-for="fill in fills" :key="fill.id" class="fill">
          <text>{{ fill.side === 'BUY' ? '买入' : '卖出' }} {{ fill.quantity }} · {{ price(fill.priceMills) }}</text>
          <text class="meta">{{ stamp(fill.barEndAt) }}</text>
        </view>
      </view>
      <button class="btn wide" @click="goReviews">去看复盘</button>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { onLoad } from "@dcloudio/uni-app";
import NavBar from "../../components/nav-bar.vue";
import StatePage from "../../components/state-page.vue";
import DayTile from "../../components/day-tile.vue";
import KlineChart from "../../components/kline-chart.vue";
import { api, ApiError, newCommand, type ReplayFill, type ReplaySnapshot } from "../../lib/api";
import { price, stamp, yuan } from "../../lib/format";
import { store } from "../../lib/store";

const sessionId = ref("");
const snap = ref<ReplaySnapshot | null>(null);
const fills = ref<ReplayFill[]>([]);
const symbol = ref("600519");
const qty = ref("60");
const reason = ref("");
const target = ref("3");
const phase = ref<"loading" | "ready" | "error">("loading");
const error = ref("");
const notice = ref("");
const busy = ref(false);

const quote = computed(() => snap.value?.quotes.find((item) => item.symbol === symbol.value) ?? null);
const lastClose = computed(() => quote.value?.bars.at(-1)?.closeMills ?? 0);
const position = computed(() => snap.value?.positions.find((item) => item.symbol === symbol.value) ?? null);

async function load() {
  phase.value = "loading";
  try {
    const [next, list] = await Promise.all([api.getSession(sessionId.value), api.getFills(sessionId.value)]);
    snap.value = next;
    fills.value = list.items;
    store.setSessionId(next.id);
    phase.value = "ready";
  } catch (e) {
    phase.value = "error";
    error.value = e instanceof ApiError ? e.message : "回放服务没有正常响应";
  }
}

async function step(mode: "BAR" | "NEXT_DAY") {
  if (!snap.value || busy.value) return;
  busy.value = true;
  notice.value = "";
  try {
    snap.value = await api.advance(snap.value.id, snap.value.version, mode, newCommand());
  } catch (e) {
    notice.value = e instanceof ApiError ? e.message : "推进失败";
    await load();
  } finally {
    busy.value = false;
  }
}

async function trade(side: "BUY" | "SELL") {
  if (!snap.value || busy.value) return;
  const quantity = Number(qty.value);
  if (!Number.isInteger(quantity) || quantity < 1) {
    notice.value = "数量请填正整数";
    return;
  }
  busy.value = true;
  notice.value = "";
  try {
    const plan = side === "BUY" && !position.value
      ? {
          reason: reason.value.trim() || null,
          targetWeightBps: target.value === "" ? null : Math.round(Number(target.value) * 1000),
          holdingBars: null,
        }
      : undefined;
    const result = await api.order(snap.value.id, {
      commandId: newCommand(),
      expectedVersion: snap.value.version,
      symbol: symbol.value,
      side,
      quantity,
      ...(plan && (plan.reason || plan.targetWeightBps !== null) ? { plan } : {}),
    });
    snap.value = result.snapshot;
    const list = await api.getFills(snap.value.id);
    fills.value = list.items;
    notice.value = result.status === "FILLED" ? "已成交" : "这一笔没有成交";
  } catch (e) {
    notice.value = e instanceof ApiError ? e.message : "下单失败";
    await load();
  } finally {
    busy.value = false;
  }
}

function goReviews() {
  uni.redirectTo({ url: "/pages/reviews/index" });
}

onLoad((query) => {
  sessionId.value = String(query?.id || store.sessionId() || "");
  load();
});
</script>

<style>
.night-page { background: #16132a; color: #f6f4ff; }
.head { display: flex; align-items: center; gap: 18rpx; }
.name { display: block; font-weight: 800; }
.price { display: block; font-size: 56rpx; }
.paper {
  margin-top: 20rpx;
  padding: 28rpx;
  border-radius: 28rpx;
  background: #221e3d;
}
.input {
  margin-top: 16rpx;
  padding: 16rpx 20rpx;
  border-radius: 16rpx;
  background: #16132a;
  color: #f6f4ff;
}
.actions { display: flex; gap: 16rpx; margin-top: 16rpx; }
.actions .btn { flex: 1; margin-top: 0 !important; }
.btn.ghost { background: #2c2848; color: #f6f4ff; }
.notice { display: block; margin-top: 16rpx; color: #ffd570; }
.fill { padding: 16rpx 0; border-top: 1px solid #38335a; }
.wide { width: 100% !important; }
.meta { color: #b7b3d1; }
</style>
