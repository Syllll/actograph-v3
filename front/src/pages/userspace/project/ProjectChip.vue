<template>
  <q-chip
    dense
    class="project-chip q-ma-none"
    :class="{ 'project-chip--icon': iconOnly }"
    :size="size"
    color="green-2"
    text-color="green-10"
    :aria-label="iconOnly ? $t('projects.one') : undefined"
  >
    <q-icon name="mdi-folder-outline" :class="{ 'q-mr-xs': !iconOnly }" aria-hidden="true" />
    <span v-if="!iconOnly" class="project-chip__label">{{ $t('projects.one') }}</span>
  </q-chip>
</template>

<script lang="ts">
import { defineComponent } from 'vue';

export default defineComponent({
  name: 'ProjectChip',
  props: { iconOnly: Boolean, size: { type: String, default: 'sm' } },
});
</script>

<style lang="scss" scoped>
.project-chip {
  font-weight: 500;
  flex-shrink: 0;
}
.project-chip--icon {
  padding-inline: 0.4em;
}
.body--dark .project-chip {
  color: #86efac !important;
  background: rgba(#86efac, 0.18) !important;
}
</style>
