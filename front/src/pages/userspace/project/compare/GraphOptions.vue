<template>
  <q-btn
    flat
    dense
    no-caps
    class="options"
    icon="mdi-tune"
    :aria-label="$t('projects.display')"
  >
    <q-tooltip>{{ $t('projects.display') }}</q-tooltip>
    <q-menu ref="menu" max-height="78vh" @show="reach" @hide="wanted = ''">
      <div ref="content" class="options__menu">
        <section class="row items-center">
          <span class="col">{{ $t('projects.zoom') }}</span>
          <q-btn
            v-for="z in zooms"
            :key="z.icon"
            flat
            round
            :icon="z.icon"
            :aria-label="$t('projects.' + z.label)"
            :disable="z.factor !== 1 / 1.5 && !zoomed"
            @click="$emit('zoom', z.factor)"
            ><q-tooltip>{{ $t('projects.' + z.label) }}</q-tooltip></q-btn
          >
        </section>
        <section class="row items-center q-gutter-x-sm">
          <span class="col">{{ $t('projects.exportData') }}</span>
          <q-btn
            v-for="f in formats"
            :key="f"
            v-close-popup
            outline
            no-caps
            icon="mdi-download"
            class="q-px-md"
            :label="f.toUpperCase()"
            :aria-label="$t('projects.exportData') + ' ' + f.toUpperCase()"
            :disable="exporting"
            @click="$emit('download', f)"
          />
        </section>
        <section>
          {{ $t('projects.height') }} ·
          {{ height ? height + ' px' : $t('projects.asOriginal') }}
          <q-slider
            :model-value="height ?? DEFAULT_GRAPH_FRIEZE_HEIGHT"
            :min="MIN_GRAPH_FRIEZE_HEIGHT"
            :max="MAX_GRAPH_FRIEZE_HEIGHT"
            :aria-label="$t('projects.height')"
            @update:model-value="height = $event ?? undefined"
            @change="update({ friezeHeight: $event })"
          />
        </section>
        <section v-for="cat in view.protocol.categories" :key="cat.key">
          <div class="options__row">
            <q-checkbox
              dense
              class="col"
              color="accent"
              :model-value="own.categoryVisible(cat.key)"
              :label="cat.name"
              @update:model-value="setCat(cat.key, { visible: $event })"
            />
            <q-select
              v-if="cat.kind === 'continuous'"
              :model-value="
                projectImposedMode(display.categories[cat.key]) ?? 'original'
              "
              outlined
              dense
              emit-value
              map-options
              options-dense
              :options="modes"
              :aria-label="$t('projects.display') + ' ' + cat.name"
              @update:model-value="setMode(cat.key, $event)"
            />
          </div>
          <label
            v-for="n in cat.codes"
            :key="n.key"
            class="options__row options__code"
          >
            <span class="col">{{ n.name }}</span>
            <input
              type="color"
              :data-color="n.key"
              :value="
                display.colors[n.key] ?? colors.get(n.key)?.[0] ?? n.color
              "
              :aria-label="$t('projects.color', { name: n.name })"
              @change="changeColor(n.key, $event)"
            />
          </label>
        </section>
        <p>{{ $t('projects.displayNote') }}</p>
        <q-btn
          v-if="ownDisplay"
          flat
          no-caps
          icon="mdi-restore"
          :label="$t('projects.restoreDisplay')"
          @click="restore"
        />
      </div>
    </q-menu>
  </q-btn>
</template>
<script lang="ts">
import { computed, defineComponent, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  DEFAULT_GRAPH_FRIEZE_HEIGHT,
  MAX_GRAPH_FRIEZE_HEIGHT,
  MIN_GRAPH_FRIEZE_HEIGHT,
  projectImposedMode,
  type ProjectDisplay,
} from '@actograph/core';
import {
  project,
  useProjectData,
  view,
} from 'src/composables/use-projects/data';
import { chronicleDisplay, hasOwnDisplay } from '../graph/chronicle';

/** How the graphs of the project are drawn, and their export. */
export default defineComponent({
  props: { zoomed: Boolean, exporting: Boolean },
  emits: ['zoom', 'download'],
  setup() {
    const { t } = useI18n(),
      { save } = useProjectData();
    const display = computed(() => project.value.display);
    const own = computed(() => chronicleDisplay(view.value, display.value));
    const update = (patch: Partial<ProjectDisplay>) =>
      save(({ display }) => ({ display: { ...display, ...patch } }));
    const setCat = (
      key: string,
      patch: Partial<ProjectDisplay['categories'][string]>
    ) => {
      const visible = own.value.categoryVisible(key);
      return save(({ display }) => {
        // Without a chosen mode, each chronicle keeps its own.
        const choice = {
          ...(display.categories[key] ?? { visible, mode: 'frieze' as const }),
          ...patch,
        };
        if (!choice.imposed) delete choice.imposed;
        return {
          display: {
            ...display,
            categories: { ...display.categories, [key]: choice },
          },
        };
      });
    };
    const setMode = (key: string, mode: 'original' | 'frieze' | 'normal') =>
      setCat(
        key,
        mode === 'original'
          ? { mode: 'frieze', imposed: undefined }
          : { mode, imposed: true }
      );
    const changeColor = (key: string, e: Event) => {
      const color = (e.target as HTMLInputElement).value;
      return save(({ display }) => ({
        display: { ...display, colors: { ...display.colors, [key]: color } },
      }));
    };
    /** Back to the graphs of the chronicles, as they are. */
    const restore = () =>
      save(({ display }) => ({
        display: {
          base: display.base,
          height: display.height,
          colors: {},
          categories: {},
        },
      }));
    const menu = ref<{ show: () => void }>(),
      content = ref<HTMLElement>(),
      wanted = ref('');
    const height = ref(display.value.friezeHeight);
    watch(display, (d) => (height.value = d.friezeHeight));
    return {
      menu,
      content,
      wanted,
      /** Called by the page: opens the menu on the colour of one observable. */
      open(key: string) {
        wanted.value = key;
        menu.value?.show();
      },
      reach() {
        const input = [
          ...(content.value?.querySelectorAll<HTMLElement>('[data-color]') ??
            []),
        ].find((el) => el.dataset.color === wanted.value);
        input?.scrollIntoView({ block: 'center' });
        input?.focus();
      },
      view,
      display,
      own,
      colors: computed(() => own.value.colors(view.value.rows)),
      height,
      update,
      setCat,
      setMode,
      changeColor,
      restore,
      ownDisplay: computed(() => hasOwnDisplay(display.value)),
      projectImposedMode,
      DEFAULT_GRAPH_FRIEZE_HEIGHT,
      MIN_GRAPH_FRIEZE_HEIGHT,
      MAX_GRAPH_FRIEZE_HEIGHT,
      formats: ['svg', 'png'] as const,
      zooms: [
        { icon: 'mdi-minus', label: 'zoomOut', factor: 1.5 },
        { icon: 'mdi-plus', label: 'zoomIn', factor: 1 / 1.5 },
        { icon: 'mdi-fit-to-screen-outline', label: 'fit', factor: 0 },
      ],
      modes: computed(() =>
        ['original', 'normal', 'frieze'].map((value) => ({
          value,
          label: t('projects.' + value),
        }))
      ),
    };
  },
});
</script>
<style lang="scss" scoped>
.options {
  min-width: 40px;
  min-height: 40px;
}
.options__menu {
  width: min(340px, 94vw);
  padding: 4px 14px 14px;
  font-size: 0.875rem;
  section {
    padding: 8px 0;
    border-bottom: 1px solid var(--line);
  }
  p {
    margin: 10px 0;
    font-size: 0.75rem;
    color: var(--text-muted);
  }
}
.options__row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  overflow-wrap: anywhere;
  .q-select {
    width: 176px;
  }
}
.options__code {
  min-height: 36px;
  padding-left: 28px;
  cursor: pointer;
  input {
    width: 36px;
    height: 28px;
    padding: 0;
    border: 1px solid var(--control);
    border-radius: 4px;
    cursor: pointer;
  }
}
</style>
