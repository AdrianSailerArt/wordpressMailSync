<script setup lang="ts">
/** Texte für Instagram und Facebook zum Kopieren. Mit `link` (nach dem Veröffentlichen) hängt er am Facebook-Text. */
import { useId } from "vue";
import type { SocialTexts } from "../../api";
import CopyButton from "../CopyButton.vue";

const props = defineProps<{ texts: SocialTexts; link?: string; readonly?: boolean }>();
const emit = defineEmits<{ change: [SocialTexts] }>();

const id = useId();
const networks = [{ key: "instagram", label: "Instagram" }, { key: "facebook", label: "Facebook" }] as const;
type Network = (typeof networks)[number]["key"];

const textOf = (key: Network) => (key === "facebook" && props.link ? `${props.texts.facebook}\n\n${props.link}` : props.texts[key]);
const onInput = (key: Network, e: Event) => emit("change", { ...props.texts, [key]: (e.target as HTMLTextAreaElement).value });
</script>

<template>
  <div class="grid gap-4 md:grid-cols-2">
    <div v-for="n in networks" :key="n.key" class="min-w-0">
      <label :for="`${id}-${n.key}`" class="label">{{ n.label }} <span class="font-normal text-fg-muted tabular-nums">{{ textOf(n.key).length }} Zeichen</span></label>
      <textarea :id="`${id}-${n.key}`" :value="textOf(n.key)" :readonly="readonly" rows="9" class="field" @input="onInput(n.key, $event)" />
      <CopyButton class="mt-2" :text="textOf(n.key)" :label="`${n.label}-Text kopieren`" />
    </div>
  </div>
</template>
