<script setup lang="ts">
/** Warnung zu einer Sperrfrist in der Mail; ist sie vorbei, nur ein Hinweis. */
import { embargoLabel, type Embargo } from "../../../../shared/editorial";
import Icon from "../Icon.vue";

defineProps<{ embargo: Embargo }>();
</script>

<template>
  <div class="alert w-full" :class="embargo.active ? 'alert-warn' : 'alert-info'">
    <Icon :name="embargo.active ? 'alert' : 'clock'" class="mt-0.5" />
    <div class="min-w-0">
      <p class="font-semibold">{{ embargo.active ? `Sperrfrist ${embargoLabel(embargo)}` : `Sperrfrist abgelaufen (${embargoLabel(embargo)})` }}</p>
      <p class="mt-0.5 text-xs break-words text-fg-muted">In der Mail: „{{ embargo.text }}“</p>
      <p v-if="embargo.active" class="mt-0.5 text-xs">Vorher nicht veröffentlichen. Bühnenpost fragt bei der Freigabe noch einmal nach.</p>
    </div>
  </div>
</template>
