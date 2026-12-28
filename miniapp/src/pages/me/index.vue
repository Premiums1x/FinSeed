<template>
  <view class="page">
    <NavBar />
    <text class="display">我的练习</text>
    <text class="lead">当前是本机演示身份，不需要注册。投资资产仍留在各自模式里，这里只汇总练习进度。</text>

    <StatePage v-if="phase === 'loading'" title="正在打开个人中心…" busy />
    <StatePage v-else-if="phase === 'error'" title="暂时读不到个人中心" :detail="error">
      <button class="btn" @click="load">重新读取</button>
    </StatePage>
    <view v-else-if="profile">
      <view class="stats">
        <view class="stat">
          <text class="label">演示身份</text>
          <text class="id">{{ profile.id }}</text>
        </view>
        <view class="stat">
          <text class="label">练习局</text>
          <text class="count figure">{{ profile.sessionCount }}</text>
        </view>
        <view class="stat">
          <text class="label">复盘报告</text>
          <text class="count figure">{{ profile.reportCount }}</text>
        </view>
      </view>
      <button class="btn wide" @click="goReviews">查看全部复盘 →</button>

      <view v-if="profile.latestReport">
        <text class="section">最近一份报告</text>
        <ReportCard :item="profile.latestReport" @open="open(profile.latestReport.id)" />
      </view>

      <text class="section">最近的练习局</text>
      <text v-if="!sessions.length" class="lead">还没有开过局。</text>
      <view v-for="item in sessions" :key="item.id" class="session">
        <view>
          <text class="session-title">{{ stamp(item.startAt) }} 开局</text>
          <text class="meta">截至 {{ stamp(item.currentAt) }} · {{ item.reportCount }} 份报告</text>
        </view>
        <text class="live">{{ item.status === "FINISHED" ? "已结束" : "可继续" }}</text>
      </view>
    </view>
    <TabBar current="me" />
  </view>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { onPullDownRefresh, onShow } from "@dcloudio/uni-app";
import NavBar from "../../components/nav-bar.vue";
import TabBar from "../../components/tab-bar.vue";
import StatePage from "../../components/state-page.vue";
import ReportCard from "../../components/report-card.vue";
import { api, ApiError, type Profile, type SessionCard } from "../../lib/api";
import { stamp } from "../../lib/format";

const profile = ref<Profile | null>(null);
const sessions = ref<SessionCard[]>([]);
const phase = ref<"loading" | "ready" | "error">("loading");
const error = ref("");

async function load() {
  phase.value = "loading";
  try {
    const [next, list] = await Promise.all([api.getProfile(), api.listSessions()]);
    profile.value = next;
    sessions.value = list.items;
    phase.value = "ready";
  } catch (e) {
    phase.value = "error";
    error.value = e instanceof ApiError ? e.message : "个人中心没有正常响应";
  } finally {
    uni.stopPullDownRefresh();
  }
}

function open(id: string) {
  uni.navigateTo({ url: `/pages/detail/index?id=${encodeURIComponent(id)}` });
}

function goReviews() {
  uni.redirectTo({ url: "/pages/reviews/index" });
}

onShow(() => load());
onPullDownRefresh(() => load());
</script>

<style>
.stats { display: flex; flex-wrap: wrap; gap: 16rpx; margin-top: 32rpx; }
.stat {
  width: calc(50% - 8rpx);
  padding: 28rpx;
  border-radius: 28rpx;
  background: #ffffff;
  box-sizing: border-box;
}
.stat:first-child { width: 100%; }
.label { display: block; color: #4a4563; font-size: 24rpx; }
.id { display: block; margin-top: 8rpx; font-size: 40rpx; font-weight: 800; }
.count { display: block; margin-top: 8rpx; font-size: 56rpx; }
.wide { width: 100% !important; margin-top: 28rpx !important; }
.section { display: block; margin-top: 40rpx; font-size: 34rpx; font-weight: 800; }
.session {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
  margin-top: 16rpx;
  padding: 28rpx;
  border-radius: 24rpx;
  background: #ffffff;
}
.session-title { display: block; font-weight: 800; }
.live { color: #3d50e6; font-size: 24rpx; font-weight: 800; }
</style>
