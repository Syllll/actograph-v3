<!--
  Liste des annotations, à droite du graphe (tout l'écran si la fenêtre est
  étroite). Le graphe reste utilisable à côté : chaque changement s'y voit.
  ActoGraph ne rédige rien : la synthèse et les noms viennent de l'utilisateur.
-->
<template>
  <q-dialog
    ref="dialogRef"
    position="right"
    full-height
    :seamless="!narrow"
    :maximized="narrow"
    transition-show="fade"
    transition-hide="fade"
    :aria-label="t('graphAnnotations.list.title')"
    @hide="onDialogHide"
  >
    <q-card
      class="annotations-panel column no-wrap"
      :class="{ 'annotations-panel--narrow': narrow }"
      data-graph-companion
      data-testid="annotations-panel"
      @keydown.esc.stop="close"
    >
      <header class="annotations-panel__header row items-center no-wrap">
        <h2>{{ t('graphAnnotations.list.title') }}</h2>
        <q-space />
        <q-btn
          flat
          dense
          no-caps
          no-wrap
          icon="mdi-content-copy"
          :label="t('graphAnnotations.list.copy')"
          :disable="!state.items.length && !state.summary"
          data-testid="annotations-copy"
          @click="copy"
        >
          <q-tooltip>{{ t('graphAnnotations.list.copyHint') }}</q-tooltip>
        </q-btn>
        <q-btn flat dense round icon="mdi-close" :aria-label="t('graphAnnotations.close')" data-testid="annotations-panel-close" @click="close" />
      </header>

      <div class="annotations-panel__body col scroll">
        <q-input
          :model-value="summary"
          type="textarea"
          outlined
          autogrow
          :readonly="readOnly"
          :maxlength="summaryMax"
          :label="t('graphAnnotations.list.summary')"
          :placeholder="t('graphAnnotations.list.summaryPlaceholder')"
          input-style="max-height: 30vh"
          data-testid="annotations-summary"
          :hint="summaryFailed ? t('graphAnnotations.list.summaryFailed') : undefined"
          :hide-bottom-space="!summaryFailed"
          @update:model-value="editSummary"
          @blur="saveSummary"
        />

        <div v-if="!state.items.length" class="annotations-panel__empty">{{ t('graphAnnotations.list.empty') }}</div>
        <template v-else>
          <div class="annotations-panel__sort row items-center no-wrap">
            <span class="annotations-panel__muted">{{ t('graphAnnotations.list.groupBy') }}</span>
            <graph-segmented v-model="grouping" small density="medium" :options="groupingOptions" :aria-label="t('graphAnnotations.list.groupBy')" />
          </div>
          <p v-if="grouping !== 'time' && !readOnly" class="annotations-panel__help">{{ t('graphAnnotations.list.nameHint') }}</p>

          <section v-for="group in groups" :key="group.key ?? 'all'" :data-testid="`annotations-group-${group.key ?? 'all'}`">
            <div class="annotations-panel__group row items-center no-wrap">
              <template v-if="group.key !== null">
                <span class="annotations-panel__badge" :style="group.style"><q-icon v-if="group.icon" :name="group.icon" size="16px" /></span>
                <annotation-name-field
                  :key="`${grouping}:${group.key}`"
                  :field="`${grouping}:${group.key}`"
                  :name="group.name"
                  :placeholder="group.defaultName"
                  :readonly="readOnly"
                  :label="t('graphAnnotations.list.nameOf', { name: group.defaultName })"
                  :write="group.rename"
                />
              </template>
              <span class="annotations-panel__muted">{{ group.countText }}</span>
              <q-space />
              <q-btn
                v-if="!readOnly"
                flat
                dense
                no-caps
                no-wrap
                size="13px"
                :icon="group.allHidden ? 'mdi-eye-outline' : 'mdi-eye-off-outline'"
                :label="t(group.allHidden ? 'graphAnnotations.list.showAll' : 'graphAnnotations.list.hideAll')"
                data-testid="annotations-group-toggle"
                @click="setHidden(group.ids, !group.allHidden)"
              />
            </div>

            <article
              v-for="item in group.items"
              :key="item.id"
              class="annotations-panel__item row no-wrap"
              :class="{ 'annotations-panel__item--hidden': item.hidden }"
              :data-testid="`annotations-item-${item.id}`"
              @mouseenter="highlight(item.id)"
              @mouseleave="highlight(null)"
              @focusin="highlight(item.id)"
              @focusout="highlight(null)"
            >
              <button
                type="button"
                class="annotations-panel__badge annotations-panel__badge--button"
                :style="item.style"
                :disabled="readOnly"
                :aria-label="t('graphAnnotations.styleButton')"
                data-testid="annotations-item-style"
              >
                <q-icon :name="item.icon" size="18px" />
                <q-tooltip>{{ item.styleName }}</q-tooltip>
                <q-menu v-if="!readOnly" anchor="bottom left" self="top left" :offset="[0, 4]">
                  <div class="q-pa-md">
                    <annotation-style-picker
                      :kind="item.kind"
                      :shape="item.shape"
                      :color="item.color"
                      @change="(style) => restyle(item.id, style)"
                    />
                  </div>
                </q-menu>
              </button>
              <div class="col annotations-panel__main">
                <div class="annotations-panel__meta">
                  <span class="annotations-panel__time">{{ item.time }}</span>
                  <span v-if="item.row">{{ item.row }}</span>
                  <span v-if="item.hidden" class="annotations-panel__tag">{{ t('graphAnnotations.list.hidden') }}</span>
                </div>
                <annotation-text-field
                  :id="item.id"
                  :text="item.text"
                  :readonly="readOnly"
                  :label="t('graphAnnotations.textLabel')"
                  :write="(text) => editText(item.id, text)"
                />
              </div>
              <q-btn
                v-if="!readOnly"
                flat
                dense
                round
                size="12px"
                icon="mdi-dots-vertical"
                class="self-start"
                :aria-label="item.text ? t('graphAnnotations.list.actions', { text: item.text }) : t('graphAnnotations.list.actionsEmpty')"
                data-testid="annotations-item-more"
              >
                <q-menu anchor="bottom right" self="top right">
                  <q-list class="annotations-panel__actions">
                    <q-item v-close-popup clickable data-testid="annotations-item-toggle" @click="setHidden([item.id], !item.hidden)">
                      <q-item-section side><q-icon :name="item.hidden ? 'mdi-eye-outline' : 'mdi-eye-off-outline'" size="20px" /></q-item-section>
                      <q-item-section>{{ t(item.hidden ? 'graphAnnotations.list.show' : 'graphAnnotations.list.hide') }}</q-item-section>
                    </q-item>
                    <q-item v-close-popup clickable class="text-negative" data-testid="annotations-item-delete" @click="remove(item.id)">
                      <q-item-section side><q-icon name="mdi-delete-outline" size="20px" color="negative" /></q-item-section>
                      <q-item-section>{{ t('graphAnnotations.delete') }}</q-item-section>
                    </q-item>
                  </q-list>
                </q-menu>
              </q-btn>
            </article>
          </section>
        </template>
      </div>
    </q-card>
  </q-dialog>
</template>

<script lang="ts">
import { computed, defineComponent, onBeforeUnmount, ref, watch } from 'vue';
import { Notify, useDialogPluginComponent, useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import {
  annotationRowNames,
  ANNOTATIONS_SUMMARY_MAX_LENGTH,
  groupAnnotations,
  isAnnotationHidden,
  resolveAnnotationStyle,
  type AnnotationColor,
  type AnnotationGrouping,
  type AnnotationItem,
  type AnnotationShape,
} from '@actograph/core';
import {
  ANNOTATION_SHAPE_ICONS,
  annotationSwatch,
  useAnnotationNames,
} from 'src/composables/graph-tools/use-annotation-names';
import { useAdjustSummaryText } from 'src/composables/graph-tools/use-adjust-summary-text';
import { useGraphAnnotations } from 'src/composables/graph-tools/use-graph-annotations';
import { useSavedDraft } from 'src/composables/graph-tools/use-saved-draft';
import { useObservation } from 'src/composables/use-observation';
import { copyAnnotations } from 'src/utils/annotations-copy';
import { NARROW_WINDOW_PX } from 'src/utils/anchored-position';
import AnnotationNameField from './AnnotationNameField.vue';
import AnnotationStylePicker from './AnnotationStylePicker.vue';
import AnnotationTextField from './AnnotationTextField.vue';
import GraphSegmented from './GraphSegmented.vue';

const GROUPINGS: Record<AnnotationGrouping, string> = {
  time: 'mdi-clock-outline',
  shape: 'mdi-shape-outline',
  color: 'mdi-palette-outline',
};

export default defineComponent({
  name: 'AnnotationsPanel',
  components: { AnnotationNameField, AnnotationStylePicker, AnnotationTextField, GraphSegmented },
  emits: [...useDialogPluginComponent.emits],
  setup() {
    const { t } = useI18n();
    const $q = useQuasar();
    const { dialogRef, onDialogHide } = useDialogPluginComponent();
    const observation = useObservation();
    const names = useAnnotationNames();
    const { formatInstants } = useAdjustSummaryText();
    const annotations = useGraphAnnotations();
    const { state, readOnly } = annotations;

    const narrow = computed(() => $q.screen.width < NARROW_WINDOW_PX);
    const close = () => dialogRef.value?.hide();

    const grouping = ref<AnnotationGrouping>('time');
    const groupingOptions = computed(() => (Object.keys(GROUPINGS) as AnnotationGrouping[]).map((id) => ({
      id, icon: GROUPINGS[id], label: t(`graphAnnotations.list.by.${id}`), testid: `annotations-by-${id}`,
    })));

    /** L'instant touché sur le graphe a des millisecondes qui ne veulent rien dire. */
    const toSecond = (ms: number): number => Math.round(ms / 1000) * 1000;
    const timeOf = (item: AnnotationItem): string =>
      formatInstants((item.to === undefined ? [item.at] : [item.at, item.to]).map(toSecond)).texts.join(' – ');
    const describe = (item: AnnotationItem) => {
      const { shape, color } = resolveAnnotationStyle(item);
      return {
        id: item.id,
        kind: item.kind,
        text: item.text,
        time: timeOf(item),
        row: annotationRowNames(item).filter(Boolean).join(' · '),
        hidden: isAnnotationHidden(item),
        shape,
        color,
        icon: ANNOTATION_SHAPE_ICONS[shape],
        style: annotationSwatch(color),
        styleName: `${names.shapeName(shape)}, ${names.colorName(color)}`,
      };
    };

    /** En-tête d'un groupe, selon ce qui le réunit. */
    const headings = {
      time: () => ({ icon: '', name: '', defaultName: '', style: {} }),
      shape: (key: string) => ({
        icon: ANNOTATION_SHAPE_ICONS[key as AnnotationShape],
        name: state.value.legend.shapes[key] ?? '',
        defaultName: names.defaultShapeName(key as AnnotationShape),
        style: {},
      }),
      color: (key: string) => ({
        icon: '',
        name: state.value.legend.colors[key] ?? '',
        defaultName: names.defaultColorName(key as AnnotationColor),
        style: annotationSwatch(key as AnnotationColor),
      }),
    };
    const countOf = (items: ReadonlyArray<{ hidden: boolean }>): string => {
      const hidden = items.filter((item) => item.hidden).length;
      const total = t('graphAnnotations.list.count', { count: items.length }, items.length);
      return hidden ? `${total}, ${t('graphAnnotations.list.hiddenCount', { count: hidden }, hidden)}` : total;
    };
    const groups = computed(() => groupAnnotations(state.value.items, grouping.value).map(({ key, items: list }) => {
      const items = list.map(describe);
      const part = grouping.value === 'shape' ? 'shapes' : 'colors';
      return {
        key,
        rename: (name: string) => annotations.setLegendName(part, key ?? '', name),
        items,
        ids: items.map(({ id }) => id),
        allHidden: items.every((item) => item.hidden),
        countText: key === null ? countOf(items) : String(items.length),
        ...headings[grouping.value](key ?? ''),
      };
    }));

    const { draft: summary, failed: summaryFailed, edit: editSummary, save: saveSummary } = useSavedDraft(
      'summary', () => state.value.summary, annotations.setSummary,
    );

    const copy = async () => {
      void saveSummary();
      try {
        await copyAnnotations({
          title: observation.sharedState.currentObservation?.name ?? '',
          summary: summary.value.trim(),
          groups: groups.value.map(({ key, name, defaultName, items }) => ({
            name: key === null ? null : name || defaultName,
            items,
          })),
          hiddenLabel: t('graphAnnotations.list.hidden'),
        });
        Notify.create({ type: 'positive', message: t('graphAnnotations.list.copied') });
      } catch (error) {
        console.error('Annotations could not be copied:', error);
        Notify.create({ type: 'negative', message: t('graphAnnotations.list.copyFailed') });
      }
    };

    // La chronique change : ce que montre la liste n'existe plus.
    watch(() => observation.sharedState.currentObservation?.id, close);
    onBeforeUnmount(() => { annotations.highlight(null); });

    return {
      t,
      dialogRef,
      onDialogHide,
      narrow,
      close,
      state,
      readOnly,
      grouping,
      groupingOptions,
      groups,
      summary,
      summaryFailed,
      editSummary,
      saveSummary,
      summaryMax: ANNOTATIONS_SUMMARY_MAX_LENGTH,
      copy,
      setHidden: annotations.setHidden,
      restyle: annotations.restyle,
      editText: annotations.editText,
      remove: annotations.remove,
      highlight: annotations.highlight,
    };
  },
});
</script>

<style scoped lang="scss">
.annotations-panel {
  width: 360px;
  max-width: 100vw;
  color: var(--text-strong);
  background: var(--surface);
  border-left: 1px solid var(--line);
}

.annotations-panel--narrow {
  width: 100%;
}

.annotations-panel__header {
  flex: 0 0 auto;
  gap: 8px;
  padding: 10px 10px 10px 16px;
  border-bottom: 1px solid var(--line);

  h2 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    line-height: 1.4;
  }
}

.annotations-panel__body {
  padding: 16px;
}

.annotations-panel__muted,
.annotations-panel__help,
.annotations-panel__empty {
  font-size: 13px;
  color: var(--text-muted);
}

.annotations-panel__muted {
  white-space: nowrap;
}

.annotations-panel__empty {
  padding: 24px 0;
}

.annotations-panel__sort {
  gap: 10px;
  margin-top: 16px;
}

.annotations-panel__help {
  margin: 8px 0 0;
}

.annotations-panel__group {
  gap: 8px;
  min-height: 36px;
  margin-top: 12px;
}

.annotations-panel__badge {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: 1.5px solid var(--line);
  border-radius: 6px;
}

.annotations-panel__badge--button {
  width: 32px;
  height: 32px;
  padding: 0;
  cursor: pointer;

  &:disabled {
    cursor: default;
  }
}

.annotations-panel__item {
  gap: 10px;
  padding: 10px 0;
  border-top: 1px solid var(--line);
}

.annotations-panel__item--hidden .annotations-panel__main,
.annotations-panel__item--hidden .annotations-panel__badge {
  opacity: 0.6;
}

.annotations-panel__actions {
  min-width: 210px;
}

.annotations-panel__main {
  min-width: 0;
}

.annotations-panel__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 8px;
  font-size: 12px;
  color: var(--text-muted);
}

.annotations-panel__time {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--text-strong);
}

.annotations-panel__tag {
  font-style: italic;
}
</style>
