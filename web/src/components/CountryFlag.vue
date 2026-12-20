<script setup lang="ts">
/** Flagge zu einem Land (ISO 3166-1 alpha-2), auf Wunsch mit Namen. */
import "flag-icons/css/flag-icons.min.css";
import { computed } from "vue";
import { countryName } from "../countries";

const props = withDefaults(defineProps<{ code: string; withName?: boolean }>(), { withName: false });
const name = computed(() => countryName(props.code));
</script>

<template>
  <span class="inline-flex items-center gap-2 align-middle" :title="name">
    <span
      class="fi shrink-0 outline outline-1 outline-line-soft"
      :class="`fi-${code.toLowerCase()}`"
      :role="withName ? undefined : 'img'"
      :aria-label="withName ? undefined : name"
      :aria-hidden="withName || undefined"
    />
    <span v-if="withName">{{ name }}</span>
  </span>
</template>
