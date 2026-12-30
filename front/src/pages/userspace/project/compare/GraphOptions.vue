<template>
  <q-btn
    ref="button"
    flat
    dense
    no-caps
    class="options"
    icon="mdi-tune"
    :label="labelled ? $t('projects.display') : undefined"
    :aria-label="$t('projects.display')"
  >
    <q-menu
      anchor="bottom right"
      self="top right"
      :offset="offset"
      max-height="78vh"
      @before-show="place"
      @hide="hidden"
    >
      <div class="options__menu">
        <section>
          <h3>{{ $t('compare.startTitle') }}</h3>
          <graph-segmented
            :model-value="display.base"
            density="medium"
            :options="bases"
            :aria-label="$t('compare.startTitle')"
            @update:model-value="setBase"
          />
        </section>
        <section v-if="!empty">
          <div class="options__line">
            <h3>{{ $t('compare.heightLabel') }}</h3>
            <span>{{ $t('compare.heightNow', { n: scale }) }}</span>
          </div>
          <q-slider
            v-model="scale"
            :min="PROJECT_GRAPH_SCALE_MIN"
            :max="100"
            :step="5"
            color="accent"
            :aria-label="$t('compare.heightLabel')"
            @change="setScale"
          />
          <div class="options__line">
            <q-btn
              flat
              dense
              no-caps
              class="options__fit"
              :label="$t('compare.fitAll')"
              @click="fitAll"
            />
            <div class="row no-wrap">
              <q-btn
                v-for="z in zooms"
                :key="z.icon"
                flat
                round
                class="options__zoom"
                :icon="z.icon"
                :aria-label="$t('projects.' + z.label)"
                :disable="z.factor !== 1 / 1.5 && !zoomed"
                @click="$emit('zoom', z.factor)"
                ><q-tooltip>{{ $t('projects.' + z.label) }}</q-tooltip></q-btn
              >
            </div>
          </div>
          <q-btn
            v-if="percent !== 100"
            flat
            dense
            no-caps
            class="options__fit"
            :label="$t('compare.heightReset')"
            @click="setScale(100)"
          />
          <p class="options__tight" role="status">
            {{ tight ? $t('compare.fitTight') : '' }}
          </p>
        </section>
        <q-list class="options__acts">
          <q-item v-if="canOrder" v-close-popup clickable @click="$emit('order')">
            <q-item-section>{{ $t('compare.orderTitle') }}</q-item-section>
            <q-item-section side
              ><q-icon name="mdi-chevron-right" size="20px"
            /></q-item-section>
          </q-item>
          <q-item v-if="colors" v-close-popup clickable @click="$emit('colors')">
            <q-item-section>{{ $t('compare.colorsTitle') }}</q-item-section>
            <q-item-section side>
              <span class="options__more"
                >{{ $t('compare.colorsNow', colors)
                }}<q-icon name="mdi-chevron-right" size="20px"
              /></span>
            </q-item-section>
          </q-item>
          <q-item v-if="canFold" clickable @click="$emit('fold')">
            <q-item-section>{{
              $t(folded ? 'compare.unfoldAll' : 'compare.foldAll')
            }}</q-item-section>
          </q-item>
          <q-expansion-item
            ref="looksItem"
            :label="$t('compare.looks')"
            @after-show="showLooks"
          >
            <div class="options__looks">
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
                  <span class="col">
                    {{ n.name }}
                    <span
                      v-if="(drawn.get(n.key)?.length ?? 0) > 1"
                      class="options__several"
                      ><i
                        v-for="color in drawn.get(n.key)"
                        :key="color"
                        :style="{ background: color }"
                      />{{ $t('compare.colorsSeveral') }}</span
                    >
                  </span>
                  <input
                    type="color"
                    :value="
                      display.colors[n.key] ?? drawn.get(n.key)?.[0] ?? n.color
                    "
                    :aria-label="$t('projects.color', { name: n.name })"
                    @change="changeColor(n.key, $event)"
                  />
                </label>
              </section>
              <section>
                <div class="options__line">
                  <span>{{ $t('projects.height') }}</span>
                  <span>{{
                    height ? height + ' px' : $t('projects.asOriginal')
                  }}</span>
                </div>
                <q-slider
                  :model-value="height ?? DEFAULT_GRAPH_FRIEZE_HEIGHT"
                  :min="MIN_GRAPH_FRIEZE_HEIGHT"
                  :max="MAX_GRAPH_FRIEZE_HEIGHT"
                  color="accent"
                  :aria-label="$t('projects.height')"
                  @update:model-value="height = $event ?? undefined"
                  @change="update({ friezeHeight: $event })"
                />
              </section>
              <p>{{ $t('projects.displayNote') }}</p>
            </div>
          </q-expansion-item>
        </q-list>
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
import { computed, defineComponent, ref, watch, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  DEFAULT_GRAPH_FRIEZE_HEIGHT,
  MAX_GRAPH_FRIEZE_HEIGHT,
  MIN_GRAPH_FRIEZE_HEIGHT,
  PROJECT_GRAPH_SCALE_MIN,
  projectGraphScale,
  projectImposedMode,
  type ProjectDisplay,
} from '@actograph/core';
import {
  project,
  useProjectData,
  view,
} from 'src/composables/use-projects/data';
import GraphSegmented from 'src/components/graph-tools/GraphSegmented.vue';
import {
  chronicleDisplay,
  hasOwnDisplay,
  withGraphScale,
} from '../graph/chronicle';

/** Everything that changes how the graphs of the project are shown, in one menu. */
export default defineComponent({
  components: { GraphSegmented },
  props: {
    zoomed: Boolean,
    labelled: Boolean,
    /** No graph to show: nothing to resize. */
    empty: Boolean,
    canOrder: Boolean,
    canFold: Boolean,
    /** How many observables the chronicles draw in several colours. */
    colors: { type: Number, default: 0 },
    /** Some groups are folded: the command unfolds them. */
    folded: Boolean,
    /** Shows every chronicle on the screen. False: they do not all fit. */
    fit: { type: Function as PropType<() => Promise<boolean>>, required: true },
  },
  /** `fitted`: the menu is closed; on a narrow screen, the graphs are further down in the page. */
  emits: ['zoom', 'order', 'colors', 'fold', 'fitted'],
  setup(props, { emit }) {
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
    const setBase = (base: string) =>
      update({ base: base as ProjectDisplay['base'] });
    // Height of the graphs: at 100 %, the one of each chronicle. Saved when the slider is released.
    const percent = computed(() => projectGraphScale(display.value));
    const scale = ref(percent.value),
      tight = ref(false);
    let asked = false;
    watch(percent, (n) => (scale.value = n));
    async function setScale(n: number | null) {
      if (n === null) return;
      tight.value = false;
      const saved = await save(({ display }) => ({
        display: withGraphScale(display, n),
      }));
      if (!saved) scale.value = percent.value;
    }
    async function fitAll() {
      tight.value = false;
      asked = true;
      tight.value = !(await props.fit());
    }
    const button = ref<{ $el: HTMLElement }>(),
      looksItem = ref<{ $el: HTMLElement }>(),
      offset = ref([0, 4]);
    const height = ref(display.value.friezeHeight);
    watch(display, (d) => (height.value = d.friezeHeight));
    return {
      button,
      looksItem,
      /** In a low window, what was just unfolded is below the menu. */
      showLooks() {
        looksItem.value?.$el.scrollIntoView({
          block: 'start',
          behavior: 'smooth',
        });
      },
      offset,
      PROJECT_GRAPH_SCALE_MIN,
      percent,
      scale,
      tight,
      setScale,
      fitAll,
      setBase,
      bases: computed(() => [
        {
          id: 'start',
          icon: 'mdi-align-horizontal-left',
          label: t('projects.start'),
          hint: t('compare.startHint'),
          testid: 'base-start',
        },
        {
          id: 'clock',
          icon: 'mdi-clock-outline',
          label: t('projects.clock'),
          hint: t('compare.clockHint'),
          testid: 'base-clock',
        },
      ]),
      /** Ends with the bar, not with the button: on a phone, the menu needs the whole width. */
      place() {
        const el = button.value?.$el,
          bar = el?.parentElement;
        if (el && bar)
          offset.value = [
            bar.getBoundingClientRect().right - el.getBoundingClientRect().right - 8,
            4,
          ];
      },
      hidden() {
        tight.value = false;
        if (asked) emit('fitted');
        asked = false;
      },
      view,
      display,
      own,
      drawn: computed(() => own.value.colors(view.value.rows)),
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
    padding: 12px 0;
    border-bottom: 1px solid var(--line);
  }
  h3 {
    margin: 0 0 8px;
    font-size: 0.875rem;
    font-weight: 600;
    line-height: 1.4;
    letter-spacing: 0;
  }
  p {
    margin: 10px 0;
    font-size: 0.75rem;
    color: var(--text-muted);
  }
}
.options__line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  h3 {
    margin: 0;
  }
  > span:last-child {
    color: var(--text-muted);
  }
}
.options__fit {
  min-height: 40px;
  color: var(--accent-text);
}
.options__zoom {
  width: 40px;
  min-height: 40px;
}
.options__menu .options__tight {
  margin: 4px 0 0;
  font-size: 0.8125rem;
  color: var(--text-strong);
  &:empty {
    margin: 0;
  }
}
.options__acts {
  margin: 4px -14px 0;
  .q-item {
    min-height: 44px;
  }
}
.options__looks {
  padding: 0 14px;
  section:last-of-type {
    border-bottom: 0;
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
.options__more {
  display: inline-flex;
  align-items: center;
  font-size: 0.8125rem;
}
.options__several {
  display: block;
  font-size: 0.75rem;
  color: var(--text-muted);
  i {
    display: inline-block;
    width: 10px;
    height: 10px;
    margin-right: 4px;
    border: 1px solid var(--line);
    border-radius: 2px;
    vertical-align: -1px;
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
