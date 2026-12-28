<template>
  <div
    v-if="tool !== 'view'"
    class="graph-tool-strip row items-center no-wrap"
    role="toolbar"
    :aria-label="t(`graphTools.${tool}`)"
  >
    <graph-segmented
      v-if="tool === 'annotate'"
      v-model="annotationKind"
      small
      :density="narrow ? 'small' : 'large'"
      :options="kindOptions"
      :aria-label="t('graphTools.annotationKind')"
    />
    <q-btn
      v-if="tool === 'annotate'"
      class="graph-bar-btn graph-tool-strip__style"
      flat
      dense
      no-caps
      no-wrap
      :aria-label="t('graphAnnotations.styleButton')"
      data-testid="graph-annotation-style"
    >
      <span class="graph-tool-strip__swatch" :style="swatch(annotationStyle.color)"><q-icon :name="shapeIcons[annotationStyle.shape]" size="17px" /></span>
      <span v-if="!narrow" class="q-ml-sm">{{ t('graphAnnotations.styleButton') }}</span>
      <q-icon name="mdi-chevron-down" size="18px" />
      <q-menu v-model="menus.style" anchor="bottom left" self="top left" :offset="[0, 4]">
        <div class="q-pa-md">
          <annotation-style-picker
            :kind="annotationKind"
            :shape="annotationStyle.shape"
            :color="annotationStyle.color"
            @change="(style) => setAnnotationStyle(annotationKind, style)"
          />
        </div>
      </q-menu>
    </q-btn>
    <!-- Fenêtre étroite : une seule phrase, les points trop rapprochés d'abord. -->
    <span
      v-if="!feedback && (tool === 'annotate' || !narrow || denseCount === 0)"
      class="graph-tool-strip__hint"
      :class="narrow && tool === 'annotate' ? 'graph-tool-strip__hint--two-lines' : 'ellipsis'"
      :data-testid="tool === 'adjust' ? 'adjust-hint' : 'annotate-hint'"
    >
      <q-icon
        v-if="tool === 'adjust'"
        :name="pointer === 'touch' ? 'mdi-gesture-tap-hold' : 'mdi-cursor-default-click-outline'"
        size="18px"
        class="q-mr-xs"
      />
      {{ hint.text }}
      <q-tooltip v-if="hint.full" max-width="360px">{{ hint.full }}</q-tooltip>
    </span>

    <q-btn
      v-if="tool === 'annotate'"
      class="graph-bar-btn graph-tool-strip__end"
      flat
      dense
      no-caps
      no-wrap
      icon="mdi-format-list-bulleted"
      :label="narrow ? undefined : t('graphAnnotations.list.button')"
      :aria-label="t('graphAnnotations.list.button')"
      data-testid="graph-annotations-list"
      @click="toggleAnnotationsPanel"
    >
      <q-tooltip>{{ t('graphAnnotations.list.hint') }}</q-tooltip>
    </q-btn>

    <template v-if="tool === 'adjust'">
      <!-- À la place des conseils, le temps de lire : rien n'est couvert, rien ne bouge. -->
      <div v-if="feedback" class="graph-tool-strip__feedback" role="alert" data-testid="graph-adjust-feedback">
        <q-icon name="mdi-check" size="18px" />
        <span class="graph-tool-strip__message">{{ feedback.message }}</span>
        <q-btn
          class="graph-bar-btn graph-tool-strip__undo"
          flat
          dense
          no-caps
          no-wrap
          :label="feedback.actionLabel"
          data-testid="graph-adjust-feedback-undo"
          @click="feedback.action()"
        />
      </div>
      <span
        v-if="!feedback && denseCount > 0"
        class="graph-tool-strip__dense ellipsis"
        :class="{ 'graph-tool-strip__dense--alone': narrow }"
        role="status"
        data-testid="adjust-dense-hint"
      >
        <q-icon name="mdi-magnify-plus-outline" size="18px" class="q-mr-xs" />
        {{ t('graphTools.hint.denseShort', { count: denseCount }, denseCount) }}
        <q-tooltip>{{ t('graphTools.hint.dense', { count: denseCount }, denseCount) }}</q-tooltip>
      </span>
      <!-- Place réservée avant la copie : le bandeau ne bouge pas au premier ajustement. -->
      <q-btn
        v-if="original.hasOriginal.value || original.keepsOriginal.value"
        class="graph-bar-btn graph-tool-strip__end"
        :class="{ invisible: !original.hasOriginal.value }"
        flat
        dense
        no-caps
        no-wrap
        icon="mdi-file-clock-outline"
        :icon-right="narrow ? undefined : 'mdi-chevron-down'"
        :label="narrow ? undefined : t('graphTools.original.menu')"
        :aria-label="t('graphTools.original.menu')"
        data-testid="graph-original-menu"
      >
        <q-menu v-model="menus.original" anchor="bottom right" self="top right" :offset="[0, 4]">
          <q-list class="q-py-xs">
            <original-readings-items />
          </q-list>
        </q-menu>
      </q-btn>
    </template>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, reactive } from 'vue';
import { useI18n } from 'vue-i18n';
import { useQuasar } from 'quasar';
import { resolveGraphEditingPolicy } from '@actograph/core';
import type { AnnotationToolKind } from '@actograph/graph';
import { useObservation } from 'src/composables/use-observation';
import { usePointerKind } from 'src/composables/use-pointer-kind';
import { useAdjustFeedbackHost } from 'src/composables/graph-tools/use-adjust-feedback';
import { useGraphTools } from 'src/composables/graph-tools/use-graph-tools';
import { useOriginalReadings } from 'src/composables/graph-tools/use-original-readings';
import { NARROW_WINDOW_PX } from 'src/utils/anchored-position';
import { trackOpenEditor } from 'src/utils/open-editors';
import { ANNOTATION_SHAPE_ICONS, annotationSwatch } from 'src/composables/graph-tools/use-annotation-names';
import { toggleAnnotationsPanel } from 'src/composables/graph-tools/use-annotations-panel';
import AnnotationStylePicker from './AnnotationStylePicker.vue';
import GraphSegmented from './GraphSegmented.vue';
import OriginalReadingsItems from './OriginalReadingsItems.vue';

const KIND_ICONS: Record<AnnotationToolKind, string> = {
  note: 'mdi-comment-text-outline',
  zone: 'mdi-select-drag',
};

/**
 * Bandeau de l'outil choisi, sous la barre : ses gestes et les commandes qui
 * n'ont de sens qu'avec lui. Rien avec Consulter : la hauteur revient au graphe.
 */
export default defineComponent({
  name: 'GraphToolStrip',
  components: { AnnotationStylePicker, GraphSegmented, OriginalReadingsItems },
  setup() {
    const { t } = useI18n();
    const $q = useQuasar();
    const { tool, annotationKind, annotationStyle, setAnnotationStyle, disabledTargetCount } = useGraphTools();
    const original = useOriginalReadings();
    const observation = useObservation();
    const pointer = usePointerKind();
    const feedback = useAdjustFeedbackHost(computed(() => tool.value === 'adjust'));
    const menus = reactive({ original: false, style: false });
    trackOpenEditor(() => menus.original || menus.style);

    const narrow = computed(() => $q.screen.width < NARROW_WINDOW_PX);
    const kindOptions = computed(() => (['note', 'zone'] as const).map((id) => ({
      id, icon: KIND_ICONS[id], label: t(`graphTools.${id}`), testid: `graph-annotation-${id}`,
    })));
    /** Phrase courte, et son détail au survol. */
    const hint = computed<{ text: string; full?: string }>(() => {
      if (tool.value === 'annotate') {
        if (annotationKind.value === 'note') return { text: t('graphTools.hint.note') };
        return { text: t(pointer.value === 'touch' ? 'graphTools.hint.zoneTouch' : 'graphTools.hint.zoneMouse') };
      }
      const { tap } = resolveGraphEditingPolicy(observation.sharedState.currentObservation);
      return {
        text: t(`graphTools.hint.${pointer.value}${narrow.value ? 'Short' : 'Line'}`),
        full: t(`graphTools.hint.${pointer.value}${tap === 'editor' ? 'Editor' : 'Menu'}`),
      };
    });

    return {
      t,
      menus,
      tool,
      annotationKind,
      annotationStyle,
      setAnnotationStyle,
      shapeIcons: ANNOTATION_SHAPE_ICONS,
      swatch: annotationSwatch,
      toggleAnnotationsPanel,
      kindOptions,
      pointer,
      narrow,
      hint,
      original,
      feedback,
      denseCount: disabledTargetCount,
    };
  },
});
</script>

<style scoped lang="scss">
.graph-tool-strip {
  height: 40px;
  gap: 12px;
  padding: 0 12px 0 16px;
  font-size: 13px;
  color: var(--text-muted);
  background: var(--tint);

  @media (pointer: coarse) {
    height: 52px;
  }
}

.graph-tool-strip__hint {
  flex: 0 1 auto;
  min-width: 0;
}

// Avec les commandes d'Annoter, une phrase entière ne tient pas sur une ligne de téléphone.
.graph-tool-strip__hint--two-lines {
  line-height: 1.25;
}

.graph-tool-strip__dense {
  flex: 0 0 auto;
  color: var(--accent-text);
  font-weight: 500;
}

.graph-tool-strip__dense--alone {
  flex: 0 1 auto;
}

.graph-tool-strip__feedback {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  color: var(--text-strong);
}

// Deux lignes au plus, dans la hauteur du bandeau (téléphone).
.graph-tool-strip__message {
  display: -webkit-box;
  min-width: 0;
  overflow: hidden;
  line-height: 1.3;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.graph-tool-strip .q-btn.graph-tool-strip__undo {
  color: var(--accent-text);
}

.graph-tool-strip__swatch {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 24px;
  border: 1.5px solid;
  border-radius: 6px;
}

.graph-tool-strip__end {
  margin-left: auto;
}
</style>
