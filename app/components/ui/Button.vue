<script setup lang="ts">
import { Button } from "@ui-sdk/vue/button"
import { computed, resolveComponent, useSlots } from "vue"
import { twMerge } from "tailwind-merge"
import type { RouteLocationRaw } from "vue-router"

const props = withDefaults(
  defineProps<{
    label?: string
    icon?: string
    trailingIcon?: string
    to?: RouteLocationRaw
    href?: string
    external?: boolean
    loading?: boolean
    disabled?: boolean
    block?: boolean
    variant?: "solid" | "outline" | "ghost" | "soft" | "link"
    color?: string
    size?: "xs" | "sm" | "md" | "lg" | "xl"
    class?: string | string[]
    ui?: { leadingIcon?: string; trailingIcon?: string }
  }>(),
  { size: "md", variant: "solid" },
)
const slots = useSlots()
const square = computed(() => !!props.icon && !props.label && !slots.default && !props.trailingIcon)
const sizes = {
  xs: "h-7 px-2 text-xs gap-1",
  sm: "h-8 px-3 text-sm gap-1.5",
  md: "h-9 px-4 text-sm gap-2",
  lg: "h-10 px-6 text-sm gap-2",
  xl: "h-11 px-6 text-base gap-2",
}
const widths = { xs: "w-7", sm: "w-8", md: "w-9", lg: "w-10", xl: "w-11" }
const looks = {
  solid: "bg-inverted text-inverted hover:bg-inverted/90 active:bg-inverted/80",
  outline:
    "text-default bg-default ring ring-inset ring-default shadow-xs hover:bg-muted active:bg-elevated dark:bg-elevated/40 dark:hover:bg-elevated",
  ghost: "text-toned hover:text-highlighted hover:bg-elevated active:bg-accented",
  soft: "text-highlighted bg-elevated hover:bg-accented",
  link: "text-toned hover:text-highlighted",
}
const link = computed(() => (props.to != null ? resolveComponent("NuxtLink") : props.href ? "a" : Button))
</script>
<template>
  <component
    :is="link"
    v-bind="to != null ? { to, external } : href ? { href } : { disabled: disabled || loading }"
    :aria-busy="loading || undefined"
    :class="
      twMerge(
        'inline-flex shrink-0 cursor-pointer items-center rounded-md font-medium whitespace-nowrap transition-[color,background-color,border-color,box-shadow,scale] duration-150 ease-out motion-safe:active:not-disabled:not-aria-disabled:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-inverted disabled:cursor-not-allowed disabled:opacity-75 aria-disabled:opacity-75',
        sizes[size],
        looks[variant],
        square && 'p-0 justify-center',
        square && widths[size],
        block && 'w-full justify-center',
        color === 'error' &&
          (variant === 'solid'
            ? 'bg-error text-white hover:bg-error/90'
            : 'text-error hover:text-error hover:bg-error/10'),
        props.class,
      )
    "
  >
    <slot name="leading">
      <Icon
        v-if="icon || loading"
        data-slot="leadingIcon"
        :name="loading ? 'i-mingcute-loading-line' : icon!"
        :class="twMerge('shrink-0', size === 'xs' ? 'size-3.5' : 'size-4', loading && 'animate-spin', ui?.leadingIcon)"
      />
    </slot>
    <slot><span v-if="label" data-slot="label">{{ label }}</span></slot>
    <slot name="trailing">
      <Icon
        v-if="trailingIcon"
        data-slot="trailingIcon"
        :name="trailingIcon"
        :class="twMerge('size-4 shrink-0', ui?.trailingIcon)"
      />
    </slot>
  </component>
</template>
