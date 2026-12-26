<template>
  <header v-if="chronicle" class="chronicle-header-bar" data-testid="chronicle-header">
    <div class="chronicle-header-bar__row row items-center no-wrap">
      <!-- Zone de texte et non champ d'une ligne : un nom long passe à la ligne au lieu d'être coupé. -->
      <q-input
        v-if="editable"
        :model-value="nameDraft ?? name"
        type="textarea"
        autogrow
        class="chronicle-header-bar__field col"
        dense
        borderless
        :aria-label="$t('chronicle.name')"
        data-testid="chronicle-header-input"
        @update:model-value="onInput"
        @focus="selectAll"
        @blur="rename"
        @keydown.enter.prevent="blurTarget"
        @keydown.esc="cancelRename"
      />
      <h1 v-else ref="nameRef" class="chronicle-header-bar__name col" data-testid="chronicle-header-name">
        {{ name }}
        <q-tooltip v-if="truncated" max-width="min(600px, 90vw)" class="chronicle-header-bar__tooltip">{{ name }}</q-tooltip>
        <q-resize-observer @resize="measure" />
      </h1>
      <chronicle-type-chip size="md" clickable class="chronicle-header-bar__chip q-my-none q-mr-none" />
      <slot />
      <q-btn
        flat
        dense
        no-caps
        icon="mdi-content-duplicate"
        :label="$t('chronicle.saveAs')"
        :aria-label="$t('chronicle.saveAs')"
        data-testid="chronicle-header-copy"
        @click="actions.saveAsObservation()"
      >
        <q-tooltip>{{ $t('chronicle.saveAsTooltip') }}</q-tooltip>
      </q-btn>
    </div>
    <interface-detour-bar />
    <project-return-bar />
  </header>
</template>

<script lang="ts">
/**
 * Bandeau de la chronique ouverte : nom complet, type et copie. Le même, au
 * même endroit, en haut de toutes les pages de la chronique (emplacement
 * `header` de `DPage`, qui reste en place quand la page défile). Il lit tout
 * lui-même : la page n'a rien à savoir du type (l'Atelier, voir sa garde).
 * L'emplacement par défaut reçoit une commande propre à la page. Dessous, sur une
 * page hors du menu de la chronique, le retour et les pages voisines.
 */
import { computed, defineComponent, nextTick, ref, watch } from 'vue';
import { Notify } from 'quasar';
import { useI18n } from 'vue-i18n';
import { useObservation } from 'src/composables/use-observation';
import { useChronicleActions } from 'src/composables/use-chronicle-actions';
import ProjectReturnBar from 'src/pages/userspace/project/ProjectReturnBar.vue';
import InterfaceDetourBar from 'src/components/chronicle-interface/InterfaceDetourBar.vue';
import ChronicleTypeChip from 'src/components/chronicle-type/ChronicleTypeChip.vue';

export default defineComponent({
  name: 'ChronicleHeader',
  components: { ChronicleTypeChip, InterfaceDetourBar, ProjectReturnBar },
  props: {
    /** Nom modifiable sur place. */
    editable: { type: Boolean, default: false },
  },
  setup(props) {
    const { t } = useI18n();
    const observation = useObservation();
    const actions = useChronicleActions();

    const chronicle = computed(() => observation.sharedState.currentObservation);
    const name = computed(() => chronicle.value?.name?.trim() ?? '');

    // Info-bulle seulement si le nom dépasse la place donnée par la feuille de style.
    const nameRef = ref<HTMLElement | null>(null);
    const truncated = ref(false);
    const measure = () => {
      const el = nameRef.value;
      truncated.value = !!el && el.scrollHeight > el.clientHeight + 1;
    };
    watch(name, () => { void nextTick(measure); });

    const nameDraft = ref<string | null>(null);
    const onInput = (value: string | number | null) => {
      nameDraft.value = String(value ?? '').replace(/\s*\n\s*/g, ' ');
    };
    const rename = async () => {
      const value = nameDraft.value?.trim() ?? '';
      nameDraft.value = null;
      const current = chronicle.value;
      if (!current?.id || !value || value === current.name || !props.editable) return;
      try {
        await observation.methods.updateObservation(current.id, { name: value });
      } catch (error) {
        console.error('Failed to rename the chronicle:', error);
        Notify.create({ type: 'negative', message: t('chronicle.renameFailed') });
      }
    };
    const blurTarget = (event: KeyboardEvent) => (event.target as HTMLElement | null)?.blur();
    const cancelRename = (event: KeyboardEvent) => {
      nameDraft.value = null;
      blurTarget(event);
    };
    const selectAll = (event: Event) => (event.target as HTMLTextAreaElement | null)?.select?.();

    return {
      actions, chronicle, name, nameRef, truncated, measure,
      nameDraft, onInput, rename, cancelRename, blurTarget, selectAll,
    };
  },
});
</script>

<style lang="scss" scoped>
// La largeur du bandeau, pas celle de la fenêtre, décide des libellés : le menu
// latéral la réduit aussi.
.chronicle-header-bar {
  flex: 0 0 auto;
  width: 100%;
  container-type: inline-size;
  background: var(--surface);
  border-bottom: 1px solid var(--line);
}

.chronicle-header-bar__row {
  min-height: 40px;
  padding: 2px 12px 2px 16px;
  gap: 8px;
}

.chronicle-header-bar__name,
.chronicle-header-bar__field :deep(textarea) {
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: normal;
  color: var(--text-strong);
  overflow-wrap: anywhere;
}

.chronicle-header-bar__name {
  position: relative;
  min-width: 0;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}

.chronicle-header-bar__field :deep(textarea) {
  min-height: 0;
  padding: 7px 0;
  max-height: 6em;
}

.chronicle-header-bar__field :deep(.q-field__control),
.chronicle-header-bar__field :deep(.q-field__control-container) {
  min-height: 0;
  padding-block: 0;
}

.chronicle-header-bar__chip {
  max-width: none;
  flex-shrink: 0;
}

.chronicle-header-bar__row :deep(.q-btn) {
  flex-shrink: 0;
  min-height: 36px;
  padding: 0 8px;
  border-radius: 8px;
  font-weight: 500;
  color: var(--text-strong);

  .q-icon {
    font-size: 20px;
  }

  .on-left {
    margin-right: 6px;
  }
}

@container (max-width: 640px) {
  .chronicle-header-bar__row {
    padding: 2px 4px 2px 12px;
    gap: 2px;
  }

  // Icônes seules : le nom garde la place, les libellés restent dans `aria-label`.
  .chronicle-header-bar__row :deep(.q-btn .block),
  .chronicle-header-bar__chip :deep(.chronicle-type-chip__label) {
    display: none !important; // `.block` de Quasar est lui-même en `!important`
  }

  .chronicle-header-bar__row :deep(.q-btn) {
    min-width: 40px;
    min-height: 40px;

    .on-left {
      margin-right: 0;
    }
  }

  .chronicle-header-bar__name,
  .chronicle-header-bar__field :deep(textarea) {
    font-size: 0.9375rem;
  }
}

// Téléphone couché : une ligne, le reste dans l'info-bulle.
@media (max-height: 480px) {
  .chronicle-header-bar__name {
    -webkit-line-clamp: 1;
  }
}
</style>

<style lang="scss">
.chronicle-header-bar__tooltip {
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}
</style>
