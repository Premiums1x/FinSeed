<template>
  <image :class="['sprout', sway ? 'sway' : '']" :src="soft ? '/static/sprout-soft.svg' : '/static/sprout.svg'" :style="{ width: size + 'rpx', height: Math.round(size * 0.85) + 'rpx' }" mode="aspectFit" />
</template>

<script setup lang="ts">
withDefaults(defineProps<{ size?: number; sway?: boolean; soft?: boolean }>(), {
  size: 72,
  sway: false,
  soft: false,
});
</script>

<style>
.sprout { display: block; }
.sway { animation: sway 2.4s ease-in-out infinite; transform-origin: 50% 90%; }
@keyframes sway { 50% { transform: rotate(3deg); } }
</style>
