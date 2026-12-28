<template>
  <view class="page">
    <NavBar />
    <text class="display">先看行情，再决定买多少。</text>

    <StatePage v-if="phase === 'loading'" title="正在打开练习…" busy />
    <StatePage v-else-if="phase === 'error'" title="暂时连不上练习服务" :detail="error">
      <button class="btn" @click="load">重新读取</button>
    </StatePage>
    <view v-else>
      <view v-if="session" class="night" @click="openDesk">
        <text class="night-k">继续这一局</text>
        <text class="night-title">截至 {{ stamp(session.currentAt) }}</text>
        <text class="night-k">总资产 {{ yuan(session.account.totalMills) }} · {{ session.status === 'FINISHED' ? '已结束' : '可继续' }}</text>
      </view>
      <button class="btn wide" @click="startDefault">{{ session ? '另开默认局' : '用默认日期开始' }}</button>
      <button class="btn ink wide" @click="goReplay">选一天开始</button>
      <view class="card" @click="goInvest">
        <text class="name">自由投资</text>
      </view>
      <view class="card" @click="goReviews">
        <text class="name">投资复盘</text>
      </view>
    </view>
    <TabBar current="home" />
  </view>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { onPullDownRefresh, onShow } from "@dcloudio/uni-app";
import NavBar from "../../components/nav-bar.vue";
import TabBar from "../../components/tab-bar.vue";
import StatePage from "../../components/state-page.vue";
import { api, ApiError, newCommand, type ReplaySnapshot } from "../../lib/api";
import { stamp, yuan } from "../../lib/format";
import { store } from "../../lib/store";

const phase = ref<"loading" | "ready" | "error">("loading");
const error = ref("");
const session = ref<ReplaySnapshot | null>(null);
const busy = ref(false);

async function load() {
  phase.value = "loading";
  try {
    const id = store.sessionId();
    session.value = id ? await api.getSession(id) : null;
    phase.value = "ready";
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) {
      store.setSessionId(null);
      session.value = null;
      phase.value = "ready";
    } else {
      phase.value = "error";
      error.value = e instanceof ApiError ? e.message : "练习服务没有正常响应";
    }
  } finally {
    uni.stopPullDownRefresh();
  }
}

async function startDefault() {
  if (busy.value) return;
  busy.value = true;
  try {
    const options = await api.replayOptions();
    const snap = await api.createSession(options.datasetId, options.defaultStartAt, newCommand());
    store.setSessionId(snap.id);
    uni.navigateTo({ url: "/pages/desk/index?id=" + encodeURIComponent(snap.id) });
  } catch (e) {
    uni.showToast({ title: e instanceof ApiError ? e.message : "开局失败", icon: "none" });
  } finally {
    busy.value = false;
  }
}

function openDesk() {
  if (session.value) uni.navigateTo({ url: "/pages/desk/index?id=" + encodeURIComponent(session.value.id) });
}
function goReplay() { uni.redirectTo({ url: "/pages/replay/index" }); }
function goInvest() { uni.redirectTo({ url: "/pages/invest/index" }); }
function goReviews() { uni.redirectTo({ url: "/pages/reviews/index" }); }

onShow(() => load());
onPullDownRefresh(() => load());
</script>

<style>
.night {
  margin-top: 28rpx;
  padding: 32rpx;
  border-radius: 28rpx;
  background: #16132a;
  color: #f6f4ff;
}
.night-k { display: block; color: #b7b3d1; font-size: 24rpx; }
.night-title { display: block; margin: 8rpx 0; font-size: 36rpx; font-weight: 800; }
.wide { width: 100% !important; }
.card {
  margin-top: 20rpx;
  padding: 28rpx;
  border-radius: 28rpx;
  background: #ffffff;
}
.name { display: block; font-size: 32rpx; font-weight: 800; }
</style>
