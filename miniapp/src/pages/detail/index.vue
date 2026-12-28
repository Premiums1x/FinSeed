<template>
  <view class="page inner">
    <NavBar title="复盘详情" back />
    <StatePage v-if="phase === 'loading'" title="正在打开这份报告…" busy />
    <StatePage v-else-if="phase === 'error'" title="暂时读不到这份报告" :detail="error">
      <button class="btn" @click="load">重新读取</button>
    </StatePage>
    <view v-else-if="report">
      <view class="hero">
        <Sprout class="mark" :size="420" soft />
        <StatusPill :status="report.status" />
        <view v-if="failed" class="block">
          <text class="display">这一轮的核算没有通过</text>
          <text class="lead">为了不给你错误的盈亏，这份报告不展示任何数字。成交记录仍然保留。</text>
        </view>
        <view v-else-if="metrics" class="block">
          <view class="head">
            <DayTile :at="buyAt" />
            <view>
              <text class="name">{{ nameOf(report.symbol) }} · 首次买入 {{ opening?.fill.quantity || "—" }} {{ unitOf(report.symbol) }}</text>
              <text class="meta">{{ parts(buyAt).y }}年 {{ parts(buyAt).weekday }}，{{ parts(buyAt).time }} 成交</text>
            </view>
          </view>
          <text class="display headline">{{ headline }}</text>
          <PositionGauge :value="metrics.entryWeightBps / 10000" :plan="planWeight === null ? null : planWeight / 10000" />
          <text v-if="gapText" class="gap">{{ gapText }}</text>
          <text class="meta">首次买入那根收盘时，该标的市值占账户总资产 {{ bpsText(metrics.entryWeightBps) }}。</text>

          <view class="night">
            <text class="night-label">本轮收益 · {{ report.evidence.length }} 笔成交</text>
            <text :class="['pnl', 'figure', toneClass(metrics.realizedMills)]">{{ yuan(metrics.realizedMills, true) }}</text>
            <text :class="['ret', toneClass(metrics.returnBps)]">{{ (metrics.returnBps / 100).toFixed(2) }}%　按累计买入金额</text>
            <view class="night-grid">
              <view>
                <text class="night-k">累计买入</text>
                <text class="figure">{{ yuan(metrics.spentMills) }}</text>
              </view>
              <view>
                <text class="night-k">持有 K 线</text>
                <text class="figure">{{ metrics.holdingBars }} 根</text>
              </view>
              <view class="wide">
                <text class="night-k">持有期间最低收盘浮盈亏 · {{ stamp(metrics.lowAt) }}</text>
                <text :class="['figure', toneClass(metrics.lowUnrealizedMills)]">{{ yuan(metrics.lowUnrealizedMills, true) }}　按收盘价估算</text>
              </view>
            </view>
            <view class="quote">
              <text v-if="report.plan?.holdingBars != null" class="night-k">计划持有 {{ report.plan.holdingBars }} 根</text>
              <text class="night-k">首次买入理由</text>
              <text class="reason">{{ report.plan?.reason || "没有记录" }}</text>
            </view>
            <button class="btn wide-btn" @click="scrollTrades">{{ metrics.trial?.plannedQty ? "换个数量试试" : "逐笔核对收益" }}</button>
          </view>
        </view>
        <view v-else class="block">
          <text class="display">数值还在核算中</text>
          <text class="lead">报告可能要几十秒。数值算好后会先显示，页面会自己继续读取。</text>
        </view>
      </view>

      <view v-if="notice" class="notice">
        <StatusPill :status="report.status" />
        <text class="notice-title">{{ notice.title }}</text>
        <text class="lead">{{ notice.detail }}</text>
      </view>

      <view v-if="metrics?.path?.length" class="section">
        <text class="display small">这 {{ metrics.holdingBars }} 根 K 线里，收益怎么走</text>
        <text class="lead">曲线是这一轮已实现加收盘浮动盈亏，来自服务端核算</text>
        <PathChart :path="metrics.path" />
      </view>

      <view v-if="report.content?.findings?.length" class="section">
        <text class="display small">AI 辅助分析</text>
        <text class="lead">每条结论都能点开支撑它的成交记录。</text>
        <view v-for="(finding, i) in report.content.findings" :key="i" class="paper">
          <text class="topic">{{ finding.topic }}</text>
          <text class="finding">{{ finding.text }}</text>
          <view class="chips">
            <button v-for="eid in finding.evidenceIds" :key="eid" class="chip" @click="openEvidence(eid)">查看 {{ eid }}</button>
          </view>
        </view>
      </view>

      <view v-if="metrics?.trial?.plannedQty" id="lab" class="section">
        <text class="display small">如果按计划买入</text>
        <view class="paper soft">
          <text class="name">按计划 {{ metrics.trial.plannedQty }} {{ unitOf(report.symbol) }}</text>
          <text :class="['pnl-sm', 'figure', toneClass(metrics.trial.plannedRealizedMills)]">{{ yuan(metrics.trial.plannedRealizedMills, true) }}</text>
          <text class="meta">只对照数量，买卖时间和价格仍按当时成交。</text>
        </view>
      </view>
      <view v-else-if="metrics?.trialReason" class="section">
        <text class="lead">{{ TRIAL_REASON[metrics.trialReason] }}</text>
      </view>

      <view id="trades" class="section">
        <text class="display small">这 {{ report.evidence.length }} 笔成交</text>
        <text class="lead">每一笔都能打开当时的行情：下单前看到什么，和成交时发生了什么。</text>
        <view class="paper trades">
          <view v-for="item in report.evidence" :key="item.id" class="trade" @click="openFill(item.fill.id)">
            <text :class="['badge', item.fill.side === 'BUY' ? 'buy' : 'sell']">{{ item.fill.side === 'BUY' ? '买' : '卖' }}</text>
            <view class="trade-main">
              <text class="name">{{ item.fill.side === 'BUY' ? '买入' : '卖出' }} {{ item.fill.quantity }} {{ unitOf(report.symbol) }} × {{ price(item.fill.priceMills) }}</text>
              <text class="meta">{{ stamp(item.fill.barEndAt) }} · 成交后剩余 {{ item.remainingQuantity }} {{ unitOf(report.symbol) }}</text>
            </view>
            <text class="eid">{{ item.id }}</text>
          </view>
        </view>
      </view>

      <view v-if="report.limitations.length" class="section">
        <text class="limit-title">这份报告的说明</text>
        <text v-for="(line, i) in report.limitations" :key="i" class="limit">· {{ line }}</text>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { onHide, onLoad, onShow, onUnload } from "@dcloudio/uni-app";
import NavBar from "../../components/nav-bar.vue";
import StatePage from "../../components/state-page.vue";
import Sprout from "../../components/sprout.vue";
import DayTile from "../../components/day-tile.vue";
import StatusPill from "../../components/status-pill.vue";
import PositionGauge from "../../components/position-gauge.vue";
import PathChart from "../../components/path-chart.vue";
import { api, ApiError, type ReportDetail } from "../../lib/api";
import {
  FAILURE,
  TRIAL_REASON,
  bpsText,
  chengFromBps,
  isPolling,
  nameOf,
  parts,
  price,
  stamp,
  toneClass,
  unitOf,
  yuan,
} from "../../lib/format";

const reportId = ref("");
const report = ref<ReportDetail | null>(null);
const phase = ref<"loading" | "ready" | "error">("loading");
const error = ref("");
let timer: ReturnType<typeof setTimeout> | null = null;

const failed = computed(() => report.value?.status === "FAILED");
const metrics = computed(() => (failed.value ? null : report.value?.metrics ?? null));
const opening = computed(() => report.value?.evidence[0] ?? null);
const buyAt = computed(() => opening.value?.fill.barEndAt ?? report.value?.cutoffAt ?? "");
const planWeight = computed(() => report.value?.plan?.targetWeightBps ?? null);
const notice = computed(() => {
  const code = report.value?.failureCode;
  return code ? FAILURE[code] ?? null : null;
});
const headline = computed(() => {
  const m = metrics.value;
  if (!m) return "";
  const target = planWeight.value;
  if (target === null || m.deviationBps === null) return `买了 ${chengFromBps(m.entryWeightBps)} 成仓，没有记录计划仓位。`;
  if (Math.abs(m.deviationBps) < 100) return `计划 ${chengFromBps(target)} 成，也确实买了 ${chengFromBps(m.entryWeightBps)} 成。`;
  if (m.deviationBps > 0) return `计划 ${chengFromBps(target)} 成，首次买了 ${chengFromBps(m.entryWeightBps)} 成。`;
  return `计划 ${chengFromBps(target)} 成，首次只买了 ${chengFromBps(m.entryWeightBps)} 成。`;
});
const gapText = computed(() => {
  const d = metrics.value?.deviationBps;
  if (d === null || d === undefined) return "";
  if (Math.abs(d) < 100) return "和计划基本一致";
  return (d > 0 ? "高出计划 " : "低于计划 ") + (Math.abs(d) / 100).toFixed(2) + " 个百分点";
});

function stopPoll() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
}

async function load() {
  stopPoll();
  if (!report.value) phase.value = "loading";
  try {
    report.value = await api.getReport(reportId.value);
    phase.value = "ready";
    if (isPolling(report.value.status)) timer = setTimeout(load, 2000);
  } catch (e) {
    phase.value = "error";
    error.value = e instanceof ApiError ? e.message : "报告服务没有正常响应";
  }
}

function openFill(fillId: string) {
  if (!report.value) return;
  uni.navigateTo({
    url: `/pages/evidence/index?sessionId=${encodeURIComponent(report.value.sessionId)}&fillId=${encodeURIComponent(fillId)}`,
  });
}

function openEvidence(eid: string) {
  const item = report.value?.evidence.find((row) => row.id === eid);
  if (item) openFill(item.fill.id);
}

function scrollTrades() {
  uni.pageScrollTo({ selector: metrics.value?.trial?.plannedQty ? "#lab" : "#trades", duration: 240 });
}

onLoad((query) => {
  reportId.value = String(query?.id || "");
  load();
});
onShow(() => {
  const pages = getCurrentPages();
  const current = pages[pages.length - 1] as { options?: { id?: string } };
  const nextId = String(current?.options?.id || reportId.value);
  if (nextId && nextId !== reportId.value) {
    reportId.value = nextId;
    report.value = null;
    load();
  }
});
onHide(stopPoll);
onUnload(stopPoll);
</script>

<style>
.hero {
  position: relative;
  overflow: hidden;
  margin: 0 -28rpx;
  padding: 12rpx 28rpx 36rpx;
  background: #eef1ff;
}
.mark {
  position: absolute;
  left: -48rpx;
  top: 72rpx;
  opacity: 0.9;
  pointer-events: none;
}
.block { position: relative; z-index: 1; margin-top: 20rpx; }
.head { display: flex; align-items: center; gap: 18rpx; }
.name { display: block; font-size: 30rpx; font-weight: 800; }
.headline { margin-top: 24rpx; font-size: 48rpx; }
.gap { display: block; margin-top: 12rpx; }
.night {
  margin-top: 32rpx;
  padding: 32rpx;
  border-radius: 28rpx;
  background: #16132a;
  color: #f6f4ff;
}
.night-label { display: block; font-weight: 800; }
.pnl { display: block; margin-top: 12rpx; font-size: 72rpx; }
.ret { display: block; margin-top: 8rpx; font-weight: 800; }
.night .up { color: #ff6a61; }
.night .down { color: #35c894; }
.night-grid { display: flex; flex-wrap: wrap; margin-top: 24rpx; padding-top: 24rpx; border-top: 1px solid #38335a; }
.night-grid > view { width: 50%; margin-bottom: 16rpx; }
.night-grid .wide { width: 100%; }
.night-k { display: block; color: #b7b3d1; font-size: 22rpx; }
.quote { margin-top: 8rpx; padding-top: 20rpx; border-top: 1px solid #38335a; }
.reason { display: block; margin-top: 8rpx; font-size: 30rpx; }
.wide-btn { width: 100% !important; }
.notice, .paper {
  margin-top: 24rpx;
  padding: 28rpx;
  border-radius: 28rpx;
  background: #ffffff;
}
.notice-title { display: block; margin-top: 12rpx; font-size: 30rpx; font-weight: 800; }
.section { margin-top: 40rpx; }
.display.small { font-size: 44rpx; }
.topic {
  display: inline-flex;
  padding: 6rpx 16rpx;
  border-radius: 999rpx;
  background: #eef1ff;
  color: #3d50e6;
  font-size: 22rpx;
  font-weight: 800;
}
.finding { display: block; margin-top: 16rpx; font-size: 30rpx; }
.soft { background: #eef1ff; }
.pnl-sm { display: block; margin-top: 12rpx; font-size: 52rpx; }
.trades { padding: 8rpx 28rpx; }
.trade {
  display: flex;
  align-items: center;
  gap: 16rpx;
  padding: 24rpx 0;
  border-top: 1px solid #dee0ee;
}
.trade:first-child { border-top: none; }
.badge {
  width: 56rpx;
  height: 56rpx;
  border-radius: 50%;
  text-align: center;
  line-height: 56rpx;
  font-weight: 900;
}
.badge.buy { background: #1c1833; color: #ffffff; }
.badge.sell { box-shadow: inset 0 0 0 2px #1c1833; }
.trade-main { flex: 1; min-width: 0; }
.eid { color: #3d50e6; font-size: 22rpx; font-weight: 800; }
.limit-title { display: block; color: #4a4563; font-size: 24rpx; font-weight: 800; }
.limit { display: block; margin-top: 8rpx; color: #4a4563; font-size: 24rpx; }
</style>
