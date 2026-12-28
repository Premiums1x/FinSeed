<template>
  <view class="wrap">
    <canvas canvas-id="kline" id="kline" class="chart" :style="{ width: width + 'px', height: height + 'px' }"></canvas>
    <view v-if="focus" class="ohlc">
      <text>{{ stamp(focus.at) }}</text>
      <text>开 {{ price(focus.openMills) }}　高 {{ price(focus.highMills) }}</text>
      <text>低 {{ price(focus.lowMills) }}　收 {{ price(focus.closeMills) }}</text>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, getCurrentInstance, nextTick, onMounted, watch } from "vue";
import { price, stamp } from "../lib/format";

type Bar = { at: string; openMills: number; highMills: number; lowMills: number; closeMills: number };

const props = defineProps<{ bars: Bar[] }>();
const sys = uni.getSystemInfoSync();
const width = Math.max(280, Math.round(Math.min(sys.windowWidth || 375, 430) - 28));
const height = 196;
const instance = getCurrentInstance();

const focus = computed(() => props.bars.at(-1) ?? null);

function draw() {
  const ctx = uni.createCanvasContext("kline", instance?.proxy);
  ctx.clearRect(0, 0, width, height);
  ctx.setFillStyle("#ffffff");
  ctx.fillRect(0, 0, width, height);

  const bars = props.bars;
  if (!bars.length) {
    ctx.draw();
    return;
  }

  const padX = 10;
  const padY = 14;
  const highs = bars.map((bar) => bar.highMills);
  const lows = bars.map((bar) => bar.lowMills);
  const max = Math.max(...highs);
  const min = Math.min(...lows);
  const span = Math.max(max - min, 1);
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const slot = innerW / bars.length;
  const body = Math.max(3, Math.min(10, slot * 0.56));

  const yOf = (mills: number) => padY + ((max - mills) / span) * innerH;

  ctx.setStrokeStyle("#dee0ee");
  ctx.setLineWidth(1);
  ctx.beginPath();
  ctx.moveTo(padX, padY);
  ctx.lineTo(width - padX, padY);
  ctx.moveTo(padX, height - padY);
  ctx.lineTo(width - padX, height - padY);
  ctx.stroke();

  bars.forEach((bar, index) => {
    const x = padX + slot * index + slot / 2;
    const up = bar.closeMills >= bar.openMills;
    const color = up ? "#d42f2b" : "#067a55";
    ctx.setStrokeStyle(color);
    ctx.setFillStyle(color);
    ctx.setLineWidth(1.5);
    ctx.beginPath();
    ctx.moveTo(x, yOf(bar.highMills));
    ctx.lineTo(x, yOf(bar.lowMills));
    ctx.stroke();
    const top = Math.min(yOf(bar.openMills), yOf(bar.closeMills));
    const h = Math.max(2, Math.abs(yOf(bar.closeMills) - yOf(bar.openMills)));
    ctx.fillRect(x - body / 2, top, body, h);
  });

  ctx.draw();
}

onMounted(() => nextTick(draw));
watch(() => props.bars, () => nextTick(draw), { deep: true });
</script>

<style>
.wrap {
  margin-top: 20rpx;
  overflow: hidden;
  border-radius: 28rpx;
  background: #ffffff;
}
.chart {
  display: block;
  width: 100%;
  height: 392rpx;
}
.ohlc {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
  padding: 0 28rpx 24rpx;
  color: #4a4563;
  font-size: 24rpx;
}
</style>
