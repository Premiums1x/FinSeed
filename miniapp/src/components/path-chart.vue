<template>
  <view class="wrap">
    <canvas canvas-id="path" id="path" class="chart" :style="{ width: width + 'px', height: height + 'px' }"></canvas>
  </view>
</template>

<script setup lang="ts">
import { getCurrentInstance, nextTick, onMounted, watch } from "vue";

const props = defineProps<{ path: { at: string; pnlMills: number }[] }>();
const sys = uni.getSystemInfoSync();
const width = Math.max(280, Math.round(Math.min(sys.windowWidth || 375, 430) - 28));
const height = 168;
const instance = getCurrentInstance();

function draw() {
  const ctx = uni.createCanvasContext("path", instance?.proxy);
  ctx.clearRect(0, 0, width, height);
  ctx.setFillStyle("#ffffff");
  ctx.fillRect(0, 0, width, height);
  const path = props.path;
  if (path.length < 2) {
    ctx.draw();
    return;
  }
  const values = path.map((p) => p.pnlMills);
  const max = Math.max(...values, 0);
  const min = Math.min(...values, 0);
  const span = Math.max(max - min, 1);
  const padX = 8;
  const padY = 16;
  const xOf = (i: number) => padX + (i / (path.length - 1)) * (width - padX * 2);
  const yOf = (v: number) => padY + ((max - v) / span) * (height - padY * 2);

  ctx.setStrokeStyle("#dee0ee");
  ctx.setLineWidth(1);
  ctx.beginPath();
  ctx.moveTo(padX, yOf(0));
  ctx.lineTo(width - padX, yOf(0));
  ctx.stroke();

  ctx.setStrokeStyle("#1c1833");
  ctx.setLineWidth(2.5);
  ctx.beginPath();
  path.forEach((point, i) => {
    const x = xOf(i);
    const y = yOf(point.pnlMills);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.draw();
}

onMounted(() => nextTick(draw));
watch(() => props.path, () => nextTick(draw), { deep: true });
</script>

<style>
.wrap {
  margin-top: 20rpx;
  overflow: hidden;
  border-radius: 28rpx;
  background: #ffffff;
}
.chart { display: block; width: 100%; height: 336rpx; }
</style>
