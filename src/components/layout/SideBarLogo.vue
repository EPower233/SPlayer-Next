<script setup lang="ts">
import { PRODUCT_NAME } from "@shared/constants/product";

defineProps<{
  collapsed: boolean;
}>();
</script>

<template>
  <div class="flex items-center justify-center h-16 shrink-0 px-4">
    <RouterLink
      to="/"
      :aria-label="PRODUCT_NAME"
      :title="collapsed ? PRODUCT_NAME : undefined"
      class="inline-flex items-center no-underline transform-gpu transition-transform duration-300 hover:scale-105 active:scale-100"
    >
      <SLogo :size="30" class="shrink-0" />
      <span
        class="inline-flex items-center gap-2 text-primary overflow-hidden whitespace-nowrap transition-[width,opacity,margin] duration-300"
        :class="collapsed ? 'w-0 opacity-0 ml-0' : 'w-[138px] ml-2'"
      >
        <span class="text-[22px] mt-0.5 leading-10 font-logo">SPlayer</span>
        <span
          class="px-1.5 py-0.5 rounded-md text-[11px] leading-4 font-bold tracking-wide bg-primary/12"
        >
          NCM
        </span>
      </span>
    </RouterLink>
  </div>
</template>
