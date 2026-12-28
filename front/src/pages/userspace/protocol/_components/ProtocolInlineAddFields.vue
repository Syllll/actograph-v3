<template>
  <!-- q-tree node headers treat Space as expand (keypress + preventDefault). Stop here so the input still receives spaces. -->
  <div
    class="protocol-inline-add row q-col-gutter-sm items-start"
    @keydown.esc.stop="onEscape"
    @keypress.stop
  >
    <div :class="mode === 'category' ? 'col-12 col-md-4' : 'col-12 col-md-4'">
      <q-input
        ref="nameInputRef"
        v-model="state.name"
        :label="nameLabel"
        :aria-label="nameLabel"
        outlined
        dense
        :disable="state.submitting"
        @keydown.enter.prevent="onEnter"
      />
    </div>
    <div class="col-12 col-md-4">
      <q-input
        v-model="state.description"
        :label="t('protocolUi.fieldDescriptionOptional')"
        outlined
        dense
        type="textarea"
        autogrow
        :disable="state.submitting"
      />
    </div>
    <div
      v-if="mode === 'category'"
      class="col-12 col-md-3 protocol-inline-add__action"
    >
      <q-btn-toggle
        v-model="state.action"
        :options="actionOptions"
        spread
        no-caps
        unelevated
        toggle-color="accent"
        toggle-text-color="white"
        :color="toggleRestColor"
        :text-color="toggleRestTextColor"
        :disable="state.submitting"
        :aria-label="t('protocolUi.fieldActionType')"
      />
    </div>
    <!-- Groupe (facultatif) et fin explicite, dès la création de la catégorie -->
    <div v-if="mode === 'category'" class="col-12 col-md-10" data-testid="inline-category-options">
      <CategoryOptionsFields
        v-model:group="state.group"
        v-model:explicit-end="state.explicitEnd"
        :action="state.action"
        :group-names="groupNames"
        :disable="state.submitting"
      />
    </div>
    <div class="col-auto">
      <!-- Hauteur d'un champ : les boutons restent en face du champ voisin,
           même quand la description ou les options prennent plusieurs lignes. -->
      <div class="protocol-inline-add__buttons row no-wrap items-center q-gutter-x-sm">
        <q-btn
          round
          unelevated
          dense
          icon="mdi-check"
          color="accent"
          text-color="white"
          :loading="state.submitting"
          :disable="state.submitting"
          :aria-label="t('protocolUi.inlineAddValidate')"
          @click="onEnter"
        >
          <q-tooltip>{{ t('protocolUi.inlineAddValidate') }}</q-tooltip>
        </q-btn>
        <!-- Mouse equivalent of Escape: same reset + cancel path. -->
        <q-btn
          round
          flat
          dense
          icon="mdi-close"
          :disable="state.submitting"
          :aria-label="t('protocolUi.inlineAddClose')"
          @click="onEscape"
        >
          <q-tooltip>{{ t('protocolUi.inlineAddClose') }}</q-tooltip>
        </q-btn>
      </div>
    </div>
    <div v-if="state.error" class="col-12 text-negative text-caption">
      {{ state.error }}
    </div>
  </div>
</template>

<script lang="ts">
import {
  defineComponent,
  reactive,
  computed,
  watch,
  ref,
  nextTick,
  PropType,
} from 'vue';
import { useI18n } from 'vue-i18n';
import { QInput, useQuasar } from 'quasar';
import { ProtocolItemActionEnum } from '@services/observations/protocol.service';
import CategoryOptionsFields from './CategoryOptionsFields.vue';

export type InlineAddMode = 'category' | 'observable';

export interface ProtocolInlineAddFieldsExpose {
  reset: () => void;
  focusName: () => void | Promise<void>;
  finishCommit: (success: boolean) => void;
}

/** Valeurs émises par `commit`. `group` et `explicitEnd` : catégorie seulement. */
export interface ProtocolInlineAddPayload {
  name: string;
  description: string;
  action: ProtocolItemActionEnum;
  group: string | null;
  explicitEnd: boolean;
}

export default defineComponent({
  name: 'ProtocolInlineAddFields',
  components: { CategoryOptionsFields },

  props: {
    mode: {
      type: String as PropType<InlineAddMode>,
      required: true,
    },
    autofocus: {
      type: Boolean,
      default: false,
    },
    /** Groupes existants (catégorie seulement). */
    groupNames: {
      type: Array as PropType<string[]>,
      default: () => [],
    },
    /** Groupe proposé (ajout depuis la section d'un groupe). */
    initialGroup: {
      type: String as PropType<string | null>,
      default: null,
    },
    /** Fin explicite cochée par défaut (réglages de la chronique). */
    defaultExplicitEnd: {
      type: Boolean,
      default: false,
    },
  },

  emits: ['commit', 'cancel'],

  setup(props, { emit, expose }) {
    const { t } = useI18n();
    const $q = useQuasar();
    const nameInputRef = ref<InstanceType<typeof QInput> | null>(null);

    const toggleRestColor = computed(() => ($q.dark.isActive ? 'grey-8' : 'grey-3'));
    const toggleRestTextColor = computed(() =>
      $q.dark.isActive ? 'white' : 'grey-8'
    );

    const state = reactive({
      name: '',
      description: '',
      action: ProtocolItemActionEnum.Continuous,
      group: props.initialGroup as string | null,
      explicitEnd: props.defaultExplicitEnd,
      error: '',
      submitting: false,
    });

    // Une catégorie discrète n'a pas de fin explicite ; revenir en continu
    // reprend la valeur par défaut.
    watch(
      () => state.action,
      (action) => {
        state.explicitEnd = action === ProtocolItemActionEnum.Discrete
          ? false
          : props.defaultExplicitEnd;
      }
    );
    watch(
      () => props.initialGroup,
      (group) => {
        state.group = group;
      }
    );

    const actionOptions = computed(() => [
      {
        label: t('protocolUi.actionTypeContinuous'),
        value: ProtocolItemActionEnum.Continuous,
      },
      {
        label: t('protocolUi.actionTypeDiscrete'),
        value: ProtocolItemActionEnum.Discrete,
      },
    ]);

    const nameLabel = computed(() =>
      props.mode === 'category'
        ? t('protocolUi.fieldCategoryName')
        : t('protocolUi.fieldObservableName')
    );

    const reset = () => {
      state.name = '';
      state.description = '';
      state.action = ProtocolItemActionEnum.Continuous;
      state.group = props.initialGroup;
      state.explicitEnd = props.defaultExplicitEnd;
      state.error = '';
      state.submitting = false;
    };

    const focusName = async () => {
      await nextTick();
      nameInputRef.value?.focus();
    };

    watch(
      () => props.autofocus,
      (shouldFocus) => {
        if (shouldFocus) {
          focusName();
        }
      },
      { immediate: true }
    );

    const onEnter = () => {
      const name = state.name.trim();
      if (!name) {
        state.error =
          props.mode === 'category'
            ? t('protocolUi.errCategoryNameRequired')
            : t('protocolUi.errObservableNameRequired');
        return;
      }
      state.error = '';
      state.submitting = true;
      const payload: ProtocolInlineAddPayload = {
        name,
        description: state.description.trim(),
        action: state.action,
        group: state.group,
        explicitEnd: state.action !== ProtocolItemActionEnum.Discrete && state.explicitEnd,
      };
      emit('commit', payload);
    };

    const onEscape = () => {
      reset();
      emit('cancel');
    };

    const finishCommit = (success: boolean) => {
      state.submitting = false;
      if (success) {
        reset();
        focusName();
      }
    };

    expose({ reset, focusName, finishCommit });

    return {
      t,
      state,
      actionOptions,
      toggleRestColor,
      toggleRestTextColor,
      nameLabel,
      nameInputRef,
      onEnter,
      onEscape,
      reset,
      finishCommit,
    };
  },
});
</script>

<style scoped lang="scss">
.protocol-inline-add {
  max-width: 56rem;
}

.protocol-inline-add__action .q-btn-toggle {
  width: 100%;
  min-height: 40px;
}

.protocol-inline-add__buttons {
  height: 40px;
}
</style>
