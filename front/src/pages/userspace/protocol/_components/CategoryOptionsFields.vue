<template>
  <div class="category-options-fields q-gutter-md">
    <!-- Groupe : choix d'un groupe existant ou création par saisie ; vide = sans groupe -->
    <q-select
      ref="groupSelectRef"
      :model-value="group"
      :options="state.filteredOptions"
      :label="vt('protocolUi.groups.label')"
      :hint="vt('protocolUi.groups.hint')"
      :placeholder="group ? undefined : vt('protocolUi.groups.none')"
      outlined
      dense
      clearable
      use-input
      hide-selected
      fill-input
      input-debounce="0"
      new-value-mode="add-unique"
      :disable="disable"
      @update:model-value="onGroupSelected"
      @filter="onFilter"
      @input-value="onInputValue"
      @blur="onBlur"
    >
      <template #no-option>
        <q-item
          v-if="state.needle"
          clickable
          @click="selectTypedGroup"
        >
          <q-item-section>
            {{ vt('protocolUi.groups.create', { name: state.needle }) }}
          </q-item-section>
        </q-item>
      </template>
      <template #after-options>
        <q-item
          v-if="state.needle && !groupNames.includes(state.needle)"
          clickable
          @click="selectTypedGroup"
        >
          <q-item-section>
            {{ vt('protocolUi.groups.create', { name: state.needle }) }}
          </q-item-section>
        </q-item>
      </template>
    </q-select>

    <!-- Fin explicite : catégories continues seulement -->
    <div>
      <q-checkbox
        :model-value="isContinuous && explicitEnd"
        :label="t('protocolUi.stateEnd.label')"
        :disable="disable || !isContinuous"
        dense
        @update:model-value="(value: boolean) => $emit('update:explicitEnd', value)"
      />
      <div class="text-caption text-grey-7 q-mt-xs">
        {{ isContinuous ? vt('protocolUi.stateEnd.hint') : vt('protocolUi.stateEnd.onlyContinuous') }}
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, reactive, computed, ref, PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import { useChronicleVocabulary } from 'src/composables/use-chronicle-vocabulary';
import { QSelect } from 'quasar';
import { ProtocolItemActionEnum } from '@services/observations/protocol.service';

export default defineComponent({
  name: 'CategoryOptionsFields',

  props: {
    group: {
      type: String as PropType<string | null>,
      default: null,
    },
    explicitEnd: {
      type: Boolean,
      default: false,
    },
    action: {
      type: String as PropType<ProtocolItemActionEnum>,
      default: ProtocolItemActionEnum.Continuous,
    },
    /** Groupes existants, dans l'ordre d'affichage. */
    groupNames: {
      type: Array as PropType<string[]>,
      default: () => [],
    },
    disable: {
      type: Boolean,
      default: false,
    },
  },

  emits: ['update:group', 'update:explicitEnd'],

  setup(props, { emit }) {
    const { t } = useI18n();
    const { vt } = useChronicleVocabulary();
    const groupSelectRef = ref<InstanceType<typeof QSelect> | null>(null);

    const state = reactive({
      filteredOptions: [...props.groupNames] as string[],
      // Texte saisi dans le champ (nom de groupe en cours de création)
      needle: '',
    });

    const isContinuous = computed(
      () => props.action !== ProtocolItemActionEnum.Discrete
    );

    const emitGroup = (value: unknown) => {
      const name = typeof value === 'string' ? value.trim() : '';
      emit('update:group', name || null);
    };

    const onGroupSelected = (value: unknown) => {
      state.needle = '';
      emitGroup(value);
    };

    const onFilter = (value: string, update: (callback: () => void) => void) => {
      update(() => {
        const needle = value.trim().toLocaleLowerCase();
        state.filteredOptions = needle
          ? props.groupNames.filter((name) => name.toLocaleLowerCase().includes(needle))
          : [...props.groupNames];
      });
    };

    const onInputValue = (value: string) => {
      const typed = value.trim();
      // Avec fill-input, le champ affiche le groupe choisi : ce n'est pas une saisie
      state.needle = typed && typed !== props.group ? typed : '';
    };

    const selectTypedGroup = () => {
      if (!state.needle) return;
      emitGroup(state.needle);
      state.needle = '';
      groupSelectRef.value?.hidePopup();
    };

    // Un nom saisi puis quitté sans Entrée est conservé (création implicite)
    const onBlur = () => {
      if (state.needle) {
        selectTypedGroup();
      }
    };

    return {
      vt,
      t,
      state,
      groupSelectRef,
      isContinuous,
      onGroupSelected,
      onFilter,
      onInputValue,
      selectTypedGroup,
      onBlur,
    };
  },
});
</script>
