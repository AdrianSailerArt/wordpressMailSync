<script setup lang="ts" generic="T extends string">
/** Reiter nach WAI-ARIA: Pfeiltasten, Pos1 und Ende wechseln; der Inhalt trägt die id `panel-<id>`. */
import { ref } from "vue";

const props = defineProps<{ tabs: readonly { id: T; label: string }[]; label: string }>();
const active = defineModel<T>({ required: true });
const list = ref<HTMLElement>();

const onKey = (e: KeyboardEvent) => {
  const index = props.tabs.findIndex((t) => t.id === active.value);
  const count = props.tabs.length;
  const next = { ArrowRight: (index + 1) % count, ArrowLeft: (index - 1 + count) % count, Home: 0, End: count - 1 }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  active.value = props.tabs[next]!.id;
  (list.value?.children[next] as HTMLElement | undefined)?.focus();
};
</script>

<template>
  <div ref="list" class="tabs" role="tablist" :aria-label="label" @keydown="onKey">
    <button
      v-for="t in tabs" :id="`tab-${t.id}`" :key="t.id" type="button" role="tab"
      :aria-selected="active === t.id" :aria-controls="`panel-${t.id}`" :tabindex="active === t.id ? 0 : -1" @click="active = t.id"
    >{{ t.label }}</button>
  </div>
</template>
