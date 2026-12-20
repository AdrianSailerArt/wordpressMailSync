<script setup lang="ts">
/** Karte mit Überschrift; rechts im Kopf Platz für Aktionen. */
import { useId } from "vue";

defineProps<{ title: string }>();
const id = useId();
</script>

<template>
  <section class="card min-w-0" :aria-labelledby="id">
    <div class="card-header">
      <h2 :id="id" class="mr-auto text-sm font-bold">{{ title }}</h2>
      <slot name="actions" />
    </div>
    <div class="card-body"><slot /></div>
  </section>
</template>
