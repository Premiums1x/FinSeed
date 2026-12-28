<template>
  <view class="page">
    <NavBar />
    <text class="display">选一天开始</text>

    <StatePage v-if="phase === 'loading'" title="正在摆好日历…" busy />
    <StatePage v-else-if="phase === 'error'" title="没有读到可选的日期" :detail="error">
      <button class="btn" @click="load">重新读取</button>
    </StatePage>
    <view v-else-if="options">
      <view v-if="session" class="card" @click="openDesk">
        <text class="name">继续当前局</text>
        <text class="meta">截至 {{ stamp(session.currentAt) }}</text>
      </view>
      <view class="chips">
        <button v-for="day in days" :key="day" :class="['chip', picked === day ? 'on' : '']" @click="picked = day">{{ label(day) }}</button>
      </view>
      <button class="btn wide" :disabled="busy" @click="start">从 {{ label(picked) }} 开始</button>
    </view>
    <TabBar current="replay" />
  </view>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { onShow } from "@dcloudio/uni-app";
import NavBar from "../../components/nav-bar.vue";
import TabBar from "../../components/tab-bar.vue";
import StatePage from "../../components/state-page.vue";
import { api, ApiError, newCommand, type ReplayOptions, type ReplaySnapshot } from "../../lib/api";
import { parts, stamp } from "../../lib/format";
import { store } from "../../lib/store";

const phase = ref<"loading" | "ready" | "error">("loading");
const error = ref("");
const options = ref<ReplayOptions | null>(null);
const session = ref<ReplaySnapshot | null>(null);
const picked = ref("");
const busy = ref(false);

const days = computed(() => options.value?.starts ?? []);
const label = (at: string) => {
  const p = parts(at);
  return p.short + " " + p.time;
};

async function load() {
  phase.value = "loading";
  try {
    options.value = await api.replayOptions();
    picked.value = options.value.defaultStartAt;
    const id = store.sessionId();
    session.value = id ? await api.getSession(id).catch(() => null) : null;
    phase.value = "ready";
  } catch (e) {
    phase.value = "error";
    error.value = e instanceof ApiError ? e.message : "回放服务没有正常响应";
  }
}

async function start() {
  if (!options.value || !picked.value || busy.value) return;
  busy.value = true;
  try {
    const snap = await api.createSession(options.value.datasetId, picked.value, newCommand());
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

onShow(() => load());
</script>

<style>
.card, .wide { margin-top: 24rpx; }
.card { padding: 28rpx; border-radius: 28rpx; background: #ffffff; }
.name { display: block; font-weight: 800; }
.wide { width: 100% !important; }
</style>
