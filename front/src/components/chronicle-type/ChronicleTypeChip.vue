<template>
  <q-chip
    v-if="presentation"
    dense
    class="chronicle-type-chip"
    :class="{ 'chronicle-type-chip--icon-only': iconOnly }"
    :size="size"
    :color="presentation.color"
    :text-color="presentation.textColor"
    :clickable="canChange"
    :role="canChange ? 'button' : iconOnly ? 'img' : undefined"
    :aria-label="ariaLabel"
    @click="onClick"
    @keydown.space="onSpace"
  >
    <q-icon
      :name="presentation.icon"
      class="chronicle-type-chip__icon"
      :class="{ 'q-mr-xs': !iconOnly }"
      aria-hidden="true"
    />
    <span v-if="!iconOnly" class="chronicle-type-chip__label">{{ label }}</span>
    <q-icon v-if="canChange" name="mdi-chevron-down" class="q-ml-xs" aria-hidden="true" />
    <q-tooltip v-if="tooltip">{{ tooltip }}</q-tooltip>
  </q-chip>
</template>

<script lang="ts">
/**
 * Puce du type d'une chronique : icône, libellé et couleurs de
 * `CHRONICLE_TYPE_PRESENTATION`. La couleur n'est jamais seule à porter
 * l'information (icône, puis libellé visible ou `aria-label`).
 */
import { computed, defineComponent, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import { resolveChronicleType, type ChronicleObservationLike } from '@actograph/core';
import { useObservation } from 'src/composables/use-observation';
import { CHRONICLE_TYPE_PRESENTATION } from 'src/chronicle-types/presentation';
import { chronicleTypeChangeAvailable, requestChronicleTypeChange } from 'src/chronicle-types/type-change-request';

export default defineComponent({
  name: 'ChronicleTypeChip',

  props: {
    /** Chronique à décrire ; sans elle, la chronique ouverte. */
    observation: {
      type: Object as PropType<ChronicleObservationLike | null>,
      default: undefined,
    },
    size: {
      type: String,
      default: 'sm',
    },
    /** Icône seule ; le libellé passe en info-bulle et en `aria-label`. */
    iconOnly: {
      type: Boolean,
      default: false,
    },
    /**
     * Propose de changer le type : à réserver à la chronique ouverte. Sans
     * effet dans une fenêtre détachée, qui n'a pas le dialogue de conversion.
     */
    clickable: {
      type: Boolean,
      default: false,
    },
  },

  emits: ['change-type'],

  setup(props, { emit }) {
    const { t } = useI18n();
    const { sharedState } = useObservation();
    const canChange = computed(() => props.clickable && chronicleTypeChangeAvailable.value);

    const presentation = computed(() => {
      const observation = props.observation ?? sharedState.currentObservation;
      return observation ? CHRONICLE_TYPE_PRESENTATION[resolveChronicleType(observation)] : null;
    });

    const label = computed(() => (presentation.value ? t(presentation.value.labelKey) : ''));

    const tooltip = computed(() => {
      const parts = [
        props.iconOnly ? label.value : '',
        canChange.value ? t('chronicleTypes.change') : '',
      ];
      return parts.filter(Boolean).join(' · ');
    });

    /** Le nom accessible contient toujours le libellé du type. */
    const ariaLabel = computed(() => {
      if (canChange.value) return `${label.value} · ${t('chronicleTypes.change')}`;
      return props.iconOnly ? label.value : undefined;
    });

    const onClick = (event?: Event) => {
      if (!canChange.value) return;
      // La puce peut être posée dans un élément lui-même cliquable.
      event?.stopPropagation();
      emit('change-type');
      requestChronicleTypeChange();
    };

    // `q-chip` gère la touche Entrée ; un bouton répond aussi à Espace.
    const onSpace = (event: KeyboardEvent) => {
      if (!canChange.value) return;
      event.preventDefault();
      onClick(event);
    };

    return {
      canChange,
      presentation,
      label,
      tooltip,
      ariaLabel,
      onClick,
      onSpace,
    };
  },
});
</script>

<style lang="scss" scoped>
.chronicle-type-chip {
  max-width: 100%;
  font-weight: 500;
}

// Thème sombre : même teinte, en voile sur le fond, au lieu d'un pastel lumineux.
.body--dark .chronicle-type-chip {
  @each $name, $tone in (
    'amber-2': #fcd34d,
    'blue-2': #93c5fd,
    'deep-purple-2': #c4b5fd,
    'blue-grey-2': #cbd5e1,
    'teal-2': #5eead4
  ) {
    &.bg-#{$name} {
      color: $tone !important;
      background: rgba($tone, 0.18) !important;
    }
  }
}

.chronicle-type-chip--icon-only {
  padding-inline: 0.4em;
}

.chronicle-type-chip__label {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
