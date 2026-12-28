<template>
  <q-btn
    flat
    dense
    no-caps
    class="height"
    icon="mdi-arrow-expand-vertical"
    :label="labelled ? $t('compare.height') : undefined"
    :aria-label="$t('compare.heightLabel')"
  >
    <q-tooltip>{{ $t('compare.heightLabel') }}</q-tooltip>
    <q-menu max-height="78vh" @hide="hidden">
      <div class="height__menu">
        <div>{{ $t('compare.heightOf', { n: shown }) }}</div>
        <q-slider
          v-model="shown"
          :min="PROJECT_GRAPH_SCALE_MIN"
          :max="100"
          :step="5"
          color="accent"
          :aria-label="$t('compare.heightLabel')"
          @change="set"
        />
        <q-btn
          outline
          no-caps
          color="accent"
          icon="mdi-fit-to-page-outline"
          :label="$t('compare.fitAll')"
          @click="fitAll"
        />
        <q-btn
          v-if="percent !== 100"
          flat
          no-caps
          color="accent"
          icon="mdi-restore"
          :label="$t('compare.heightReset')"
          @click="set(100)"
        />
        <p class="height__tight" role="status">
          {{ tight ? $t('compare.fitTight') : '' }}
        </p>
        <p>{{ $t('compare.heightNote') }}</p>
      </div>
    </q-menu>
  </q-btn>
</template>
<script lang="ts">
import { computed, defineComponent, ref, watch, type PropType } from 'vue';
import { PROJECT_GRAPH_SCALE_MIN, projectGraphScale } from '@actograph/core';
import { project, useProjectData } from 'src/composables/use-projects/data';
import { withGraphScale } from '../graph/chronicle';

/** Height of the graphs, chosen by the user: at 100 %, the one of each chronicle. */
export default defineComponent({
  props: {
    labelled: Boolean,
    /** Shows every chronicle on the screen. False: they do not all fit. */
    fit: { type: Function as PropType<() => Promise<boolean>>, required: true },
  },
  /** The menu is closed: on a narrow screen, the graphs are further down in the page. */
  emits: ['fitted'],
  setup(props, { emit }) {
    const { save } = useProjectData();
    const percent = computed(() => projectGraphScale(project.value.display));
    // Saved when the slider is released.
    const shown = ref(percent.value),
      tight = ref(false);
    let asked = false;
    watch(percent, (n) => (shown.value = n));
    return {
      PROJECT_GRAPH_SCALE_MIN,
      percent,
      shown,
      tight,
      async set(n: number | null) {
        if (n === null) return;
        tight.value = false;
        const saved = await save(({ display }) => ({
          display: withGraphScale(display, n),
        }));
        if (!saved) shown.value = percent.value;
      },
      async fitAll() {
        tight.value = false;
        asked = true;
        tight.value = !(await props.fit());
      },
      hidden() {
        tight.value = false;
        if (asked) emit('fitted');
        asked = false;
      },
    };
  },
});
</script>
<style lang="scss" scoped>
.height {
  min-width: 40px;
  min-height: 40px;
}
.height__menu {
  width: min(320px, 94vw);
  padding: 12px 16px;
  font-size: 0.875rem;
  .q-btn {
    min-height: 40px;
    margin: 4px 6px 4px 0;
  }
  p {
    margin: 8px 0 0;
    font-size: 0.75rem;
    color: var(--text-muted);
    &:empty {
      margin: 0;
    }
  }
  .height__tight {
    font-size: 0.8125rem;
    color: var(--text-strong);
  }
}
</style>
