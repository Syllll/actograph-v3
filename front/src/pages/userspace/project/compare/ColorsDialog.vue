<template>
  <q-dialog
    :model-value="modelValue"
    class="actograph-dialog"
    :persistent="saving"
    :aria-label="$t('compare.colorsTitle')"
    @before-show="read"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <DDialogCard
      class="colors"
      size="lg"
      :title="$t('compare.colorsTitle')"
      :cancel-label="$t('compare.cancel')"
      :cancel-disable="saving"
      :submit-label="$t('compare.colorsApply')"
      :submit-disable="!changed"
      :submit-loading="saving"
      @cancel="$emit('update:modelValue', false)"
      @submit="submit"
    >
      <p>
        {{ $t('compare.colorsIntro', all.length) }}
        {{ $t('compare.colorsSafe') }}
        {{ $t('compare.colorsNumber') }}
      </p>
      <section v-if="all.length > 1" class="colors__all">
        <h3>{{ $t('compare.colorsAll') }}</h3>
        <q-select
          v-model="from"
          outlined
          dense
          emit-value
          map-options
          :options="sources"
          :label="$t('compare.colorsAllLabel')"
          @update:model-value="take"
        />
        <p role="status">{{ said }}</p>
      </section>
      <section v-for="c in list" :key="c.key">
        <h3>{{ c.name }}</h3>
        <fieldset v-for="n in c.codes" :key="n.key" class="colors__row">
          <legend>{{ n.name }}</legend>
          <div class="colors__chips">
            <label class="chip" :title="$t('compare.colorsKeepHint')">
              <input
                type="radio"
                :name="'color-' + n.key"
                :checked="!chosen[n.key]"
                @change="choose(n.key)"
              />
              <span>{{ $t('compare.colorsKeep') }}</span>
            </label>
            <label
              v-for="o in n.options"
              :key="o.color"
              class="chip"
              :title="nameList(o.ids, 6)"
            >
              <input
                type="radio"
                :name="'color-' + n.key"
                :checked="chosen[n.key] === o.color"
                :aria-label="$t('compare.colorsOption', { names: nameList(o.ids) })"
                @change="choose(n.key, o.color)"
              />
              <span
                ><i
                  :class="{ dot: c.kind === 'discrete' }"
                  :style="{ background: o.color }"
                />{{ $t('compare.colorsIn', o.ids.length) }}</span
              >
            </label>
            <label class="chip">
              <input
                type="color"
                :value="chosen[n.key] ?? n.options[0].color"
                :aria-label="$t('projects.color', { name: n.name })"
                @change="choose(n.key, valueOf($event))"
              />
              <span :class="{ chip__on: isOther(n) }"
                ><i
                  v-if="isOther(n)"
                  :class="{ dot: c.kind === 'discrete' }"
                  :style="{ background: chosen[n.key] }"
                /><q-icon v-else name="mdi-palette-outline" size="16px" />{{
                  $t('compare.colorsOther')
                }}</span
              >
            </label>
          </div>
          <p v-if="clashes.get(n.key)" class="colors__clash">
            {{ $t('compare.colorsClash', { names: quotedList(clashes.get(n.key) ?? []) }) }}
          </p>
        </fieldset>
      </section>
      <q-btn
        v-if="count"
        flat
        dense
        no-caps
        icon="mdi-restore"
        class="colors__reset"
        :label="$t('compare.colorsReset')"
        @click="reset"
      />
      <template #footer-hint>
        <span role="status">{{ hint }}</span>
      </template>
    </DDialogCard>
  </q-dialog>
</template>
<script lang="ts">
import { computed, defineComponent, ref, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ProjectRow } from '@actograph/core';
import { DDialogCard } from '@lib-improba/components/app/modals';
import {
  notice,
  project,
  useProjectData,
  view,
} from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';
import { trackOpenEditor } from 'src/utils/open-editors';
import {
  colorChoices,
  colorClashes,
  type ColorChoice,
} from '../graph/chronicle';

/** Value of the list for the most frequent colours, the others being identifiers. */
const FREQUENT = 0;
/** One colour for each observable that the chronicles draw differently. Nothing is
 * chosen for the user, and nothing changes before it is applied. */
export default defineComponent({
  components: { DDialogCard },
  props: {
    modelValue: Boolean,
    /** Chronicles which have a graph on the page. */
    rows: { type: Array as PropType<ProjectRow[]>, required: true },
  },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    const { t } = useI18n(),
      { save } = useProjectData(),
      { nameList, quotedList, name } = useProjectFormat();
    trackOpenEditor(() => props.modelValue);
    const chosen = ref<Record<string, string>>({}),
      from = ref<number | null>(null),
      said = ref(''),
      saving = ref(false);
    const list = computed(() =>
      props.modelValue
        ? colorChoices(view.value, project.value.display, props.rows)
        : []
    );
    const all = computed(() => list.value.flatMap((c) => c.codes));
    const saved = (key: string) =>
      project.value.display.colors[key]?.toLowerCase();
    const count = computed(
      () => all.value.filter((n) => chosen.value[n.key]).length
    );
    const changed = computed(() =>
      all.value.some((n) => chosen.value[n.key] !== saved(n.key))
    );
    /** A colour given to another observable, in the menu, is kept. */
    const colorsToSave = (colors: Record<string, string>) => {
      const keys = all.value.map((n) => n.key);
      return {
        ...Object.fromEntries(
          Object.entries(colors).filter(([key]) => !keys.includes(key))
        ),
        ...chosen.value,
      };
    };
    function choose(key: string, color?: string) {
      const next = { ...chosen.value };
      if (color) next[key] = color.toLowerCase();
      else delete next[key];
      chosen.value = next;
    }
    return {
      nameList,
      quotedList,
      list,
      all,
      chosen,
      from,
      said,
      saving,
      count,
      changed,
      choose,
      valueOf: (e: Event) => (e.target as HTMLInputElement).value,
      isOther: (n: ColorChoice) =>
        !!chosen.value[n.key] &&
        !n.options.some((o) => o.color === chosen.value[n.key]),
      sources: computed(() => [
        { value: FREQUENT, label: t('compare.colorsFrequent') },
        ...props.rows
          .filter((r) =>
            all.value.some((n) =>
              n.options.some((o) => o.ids.includes(r.observationId))
            )
          )
          .map((r) => ({
            value: r.observationId,
            label: t('compare.colorsFrom', { name: r.source.name }),
          })),
      ]),
      clashes: computed(() =>
        colorClashes(
          view.value,
          project.value.display,
          props.rows,
          colorsToSave(project.value.display.colors)
        )
      ),
      hint: computed(() => {
        if (changed.value)
          return t('compare.colorsCount', {
            n: count.value,
            total: all.value.length,
          });
        return t(count.value ? 'compare.colorsSame' : 'compare.colorsNone');
      }),
      read() {
        chosen.value = Object.fromEntries(
          all.value.flatMap((n) => {
            const color = saved(n.key);
            return color ? [[n.key, color]] : [];
          })
        );
        from.value = null;
        said.value = '';
      },
      /** Fills the choices below, which the user can still change. */
      take(id: number) {
        const next = { ...chosen.value },
          missing: string[] = [];
        for (const n of all.value) {
          const option =
            id === FREQUENT
              ? n.options[0]
              : n.options.find((o) => o.ids.includes(id));
          if (option) next[n.key] = option.color;
          else missing.push(n.name);
        }
        chosen.value = next;
        said.value = [
          t('compare.colorsTaken'),
          ...(missing.length
            ? [
                t(
                  'compare.colorsMissing',
                  { name: name(id), names: quotedList(missing) },
                  missing.length
                ),
              ]
            : []),
        ].join(' ');
      },
      reset() {
        chosen.value = {};
        from.value = null;
        said.value = '';
      },
      async submit() {
        if (saving.value) return;
        saving.value = true;
        try {
          const ok = await save(({ display }) => ({
            display: {
              ...display,
              colors: colorsToSave(display.colors),
            },
          }));
          if (!ok) return;
          notice(t('compare.colorsDone'));
          emit('update:modelValue', false);
        } finally {
          saving.value = false;
        }
      },
    };
  },
});
</script>
<style lang="scss" scoped>
.colors {
  font-size: 0.875rem;
  overflow-wrap: anywhere;
  :deep(.text-uppercase) {
    text-transform: none !important;
  }
  p {
    margin: 0 0 12px;
  }
  h3 {
    margin: 0 0 4px;
    font-size: 0.9375rem;
    font-weight: 600;
    line-height: 1.4;
    letter-spacing: 0;
  }
  section {
    margin-bottom: 16px;
  }
}
.colors__all {
  padding: 12px;
  border-radius: 8px;
  background: var(--notice-bg);
  color: var(--notice-text);
  .q-select {
    margin-top: 8px;
    border-radius: 4px;
    background: var(--surface);
  }
  p {
    margin: 8px 0 0;
    &:empty {
      display: none;
    }
  }
}
.colors__row {
  min-width: 0;
  margin: 0;
  padding: 8px 0 10px;
  border: 0;
  border-top: 1px solid var(--line);
  legend {
    float: left;
    width: 100%;
    margin-bottom: 6px;
    padding: 0;
    font-weight: 500;
  }
}
.colors__chips {
  clear: both;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.chip {
  position: relative;
  cursor: pointer;
  input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: pointer;
    &[type='radio'] {
      pointer-events: none;
    }
  }
  span {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 38px;
    padding: 0 10px;
    font-size: 0.8125rem;
    border: 1px solid var(--control);
    border-radius: 20px;
    background: var(--surface);
  }
  i:not(.q-icon) {
    width: 18px;
    height: 18px;
    border: 1px solid var(--line);
    border-radius: 3px;
  }
  .dot {
    border-radius: 50%;
  }
  input:checked + span,
  .chip__on {
    border-color: var(--accent-text);
    box-shadow: inset 0 0 0 1px var(--accent-text);
    font-weight: 600;
  }
  input:focus-visible + span {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
}
.colors .colors__clash {
  margin: 6px 0 0;
  font-size: 0.8125rem;
  color: var(--text-muted);
}
.colors__reset {
  min-height: 40px;
}
</style>
