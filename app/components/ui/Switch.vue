<script setup lang="ts">
import { Switch, SwitchThumb } from "@ui-sdk/vue/switch"
import { useId } from "vue"
defineOptions({ inheritAttrs: false })
const checked = defineModel<boolean>({ default: false })
defineProps<{
  ariaLabel?: string
  label?: string
  description?: string
  loading?: boolean
  disabled?: boolean
  size?: string
  ui?: { description?: string }
}>()
const id = useId()
</script>
<template>
  <div class="flex items-start gap-2" v-bind="$attrs">
    <Switch
      :id="id"
      v-model="checked"
      :disabled="disabled || loading"
      :aria-label="ariaLabel ?? label"
      :aria-describedby="description ? id + '-desc' : undefined"
      class="relative mt-0.5 inline-flex shrink-0 items-center rounded-full p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
      :class="[size === 'sm' ? 'h-4 w-7' : 'h-5 w-9', checked ? 'bg-inverted' : 'bg-accented']"
    >
      <SwitchThumb
        class="rounded-full bg-white shadow-sm transition-transform motion-reduce:transition-none dark:bg-default"
        :class="[size === 'sm' ? 'size-3' : 'size-4', checked && (size === 'sm' ? 'translate-x-3' : 'translate-x-4')]"
      />
    </Switch>
    <label v-if="label" :for="id" class="flex min-w-0 cursor-pointer flex-col gap-0.5 text-sm font-medium"
      >{{ label
      }}<span v-if="description" :id="id + '-desc'" class="text-sm font-normal text-muted" :class="ui?.description">{{
        description
      }}</span></label
    >
  </div>
</template>
