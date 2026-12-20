<script setup lang="ts">
/** Text in die Zwischenablage kopieren, mit Rückmeldung am Knopf (auch für Screenreader). */
import { ref } from "vue";
import Icon from "./Icon.vue";

const props = defineProps<{ text: string; label: string }>();
const state = ref<"" | "done" | "failed">("");
let timer: ReturnType<typeof setTimeout> | undefined;

const copy = async () => {
  clearTimeout(timer);
  try {
    await navigator.clipboard.writeText(props.text);
    state.value = "done";
  } catch {
    state.value = "failed";
  }
  timer = setTimeout(() => (state.value = ""), 2500);
};
</script>

<template>
  <button type="button" class="btn btn-sm" :disabled="!text" :aria-label="label" @click="copy">
    <Icon :name="state === 'done' ? 'check' : 'copy'" :size="13" />
    <span aria-live="polite">{{ state === "done" ? "Kopiert" : state === "failed" ? "Bitte von Hand markieren" : "Kopieren" }}</span>
  </button>
</template>
