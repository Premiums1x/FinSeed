<template>
  <view class="gauge">
    <view class="cells">
      <view v-for="i in 10" :key="i" class="cell">
        <view
          v-for="(part, k) in fills(i - 1)"
          :key="k"
          class="fill"
          :style="{ left: part.left, width: part.width, background: part.background }"
        ></view>
      </view>
    </view>
    <view v-if="plan !== null" class="flag what" :style="{ left: flagLeft(plan) }">计划</view>
    <view class="flag ink" :style="{ left: flagLeft(value) }">实际</view>
  </view>
</template>

<script setup lang="ts">
const props = defineProps<{ value: number; plan: number | null }>();

const clamp = (v: number) => Math.min(1, Math.max(0, v));

function fills(index: number) {
  const lo = index / 10;
  const hi = lo + 0.1;
  const v = clamp(props.value);
  const p = props.plan === null ? null : clamp(props.plan);
  const inside = p === null ? v : Math.min(v, p);
  const parts = [
    { from: 0, to: inside, background: "#1c1833" },
    { from: inside, to: v, background: "repeating-linear-gradient(-45deg, #1c1833 0 3px, rgb(28 24 51 / 0.16) 3px 7px)" },
    ...(p !== null && p > v ? [{ from: v, to: p, background: "rgb(61 80 230 / 0.34)" }] : []),
  ];
  return parts
    .map((part) => {
      const a = Math.max(part.from, lo);
      const b = Math.min(part.to, hi);
      if (b - a <= 1e-6) return null;
      return { left: ((a - lo) * 1000) + "%", width: ((b - a) * 1000) + "%", background: part.background };
    })
    .filter(Boolean) as { left: string; width: string; background: string }[];
}

function flagLeft(v: number) {
  return clamp(v) * 100 + "%";
}
</script>

<style>
.gauge { position: relative; height: 120rpx; margin-top: 28rpx; }
.cells { display: flex; gap: 6rpx; padding-top: 36rpx; }
.cell {
  position: relative;
  flex: 1;
  height: 48rpx;
  overflow: hidden;
  border-radius: 12rpx;
  background: #ffffff;
}
.fill { position: absolute; top: 0; bottom: 0; }
.flag {
  position: absolute;
  top: 0;
  transform: translateX(-50%);
  padding: 0 8rpx;
  border-radius: 999rpx;
  color: #ffffff;
  font-size: 18rpx;
  font-weight: 800;
  line-height: 28rpx;
}
.flag.ink { background: #1c1833; }
.flag.what { background: #3d50e6; top: 88rpx; }
</style>
