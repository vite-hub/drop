<script setup lang="ts">
import DropMark from "../../../app/components/DropMark.vue"
</script>

<!-- A page with two people on it: Ana asks about the Sign up button, Leo replies, Leo's cursor, and Drop's pill. -->
<template>
  <div class="relative h-56 overflow-hidden rounded-xl bg-muted ring ring-default" aria-hidden="true">
    <span class="absolute top-5 left-5 h-2 w-20 rounded-full bg-accented" />
    <span class="absolute top-5 right-5 h-2 w-24 rounded-full bg-accented" />
    <span class="absolute top-12 left-5 h-3.5 w-48 rounded bg-accented" />
    <span class="absolute top-19 left-5 h-2 w-60 rounded-full bg-accented/70" />
    <span class="absolute top-23 left-5 h-2 w-52 rounded-full bg-accented/70" />
    <span
      class="absolute top-30 left-5 grid h-7 w-24 place-items-center rounded-md bg-accented text-[11px] font-medium text-toned"
      >Sign up</span
    >
    <span class="absolute top-29 left-4 h-9 w-26 rounded-lg border-[1.5px] border-dashed border-info" />
    <span
      class="absolute top-23.5 left-28 grid size-6 place-items-center rounded-full rounded-bl-none bg-inverted text-[11px] font-medium text-inverted ring-2 ring-(--ui-bg-muted)"
      >A</span
    >

    <div
      class="absolute top-12 right-5 w-52 max-w-[calc(100%_-_9.75rem)] rounded-lg bg-default p-3 text-xs shadow-md ring ring-default max-[26.25rem]:top-8 max-[26.25rem]:p-2"
    >
      <p class="flex items-center gap-1.5">
        <span class="grid size-4 place-items-center rounded-full bg-inverted text-[9px] font-medium text-inverted"
          >A</span
        >
        <span class="font-medium text-highlighted">Ana</span>
      </p>
      <p class="mt-1 text-toned">Can this say "Start free"?</p>
      <p class="mt-2.5 flex items-center gap-1.5">
        <span class="grid size-4 place-items-center rounded-full bg-info text-[9px] font-medium text-white">L</span>
        <span class="font-medium text-highlighted">Leo</span>
      </p>
      <p class="mt-1 text-toned">Yes, changing it now.</p>
    </div>

    <span class="absolute top-29 left-52 flex items-start max-[30rem]:top-16 max-[30rem]:left-10">
      <svg viewBox="0 0 16 16" class="size-4 text-info drop-shadow-sm">
        <path fill="currentColor" stroke="white" stroke-width="1.2" d="M2.5 1.5 13 7.2l-4.6 1.1-2.1 4.4z" />
      </svg>
      <span class="mt-3 -ml-1 rounded-full bg-info px-1.5 py-px text-[10px] font-medium text-white">Leo</span>
    </span>

    <div
      class="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-xl bg-neutral-900/95 p-1 text-xs text-white shadow-lg ring ring-white/10"
    >
      <span class="grid size-7 place-items-center"><DropMark class="h-3.5 w-5" /></span>
      <span class="flex h-7 items-center gap-1.5 rounded-lg px-2.5 font-medium"
        ><UIcon name="i-mingcute-chat-1-line" class="size-3.5" />Comment</span
      >
      <span class="grid h-5 min-w-5 place-items-center rounded-full bg-white/15 px-1.5 font-mono text-[10px]">2</span>
      <span class="ms-1 me-1 flex -space-x-1.5">
        <span
          class="grid size-5 place-items-center rounded-full bg-neutral-100 text-[9px] font-medium text-neutral-900 ring-2 ring-neutral-900"
          >A</span
        >
        <span class="grid size-5 place-items-center rounded-full bg-info text-[9px] font-medium ring-2 ring-neutral-900"
          >L</span
        >
      </span>
    </div>
  </div>
</template>
