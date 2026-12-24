<template>
  <q-dialog ref="dialogRef" class="actograph-dialog" @hide="handleDialogHide">
    <DDialogCard
      :title="$t('dialogs.createObservation.title')"
      size="sm"
      :cancelLabel="$t('dialogs.cancel')"
      :submitLabel="$t('dialogs.createObservation.submit')"
      :submitDisable="!methods.isValid || state.creating"
      :submitLoading="state.creating"
      @cancel="onCancelClick"
      @submit="onOKClick"
    >
      <div class="column q-gutter-md">
        <div class="column q-gutter-xs">
          <div class="text-body2">{{ $t('dialogs.createObservation.typeLabel') }}</div>
          <q-select
            v-model="state.typeId"
            data-testid="creation-type"
            :aria-label="$t('dialogs.createObservation.typeLabel')"
            :options="typeOptions"
            option-label="label"
            option-value="value"
            emit-value
            map-options
            outlined
            dense
            hide-bottom-space
          >
            <template v-slot:selected-item="scope">
              <div class="row items-center no-wrap q-gutter-x-sm">
                <q-avatar size="24px" :icon="scope.opt.icon" :color="scope.opt.color" :text-color="scope.opt.textColor" />
                <span>{{ scope.opt.label }}</span>
              </div>
            </template>
            <template v-slot:option="scope">
              <q-item v-bind="scope.itemProps">
                <q-item-section avatar>
                  <q-avatar size="34px" :icon="scope.opt.icon" :color="scope.opt.color" :text-color="scope.opt.textColor" />
                </q-item-section>
                <q-item-section>
                  <q-item-label>{{ scope.opt.label }}</q-item-label>
                  <q-item-label caption>{{ scope.opt.description }}</q-item-label>
                </q-item-section>
              </q-item>
            </template>
          </q-select>
          <div class="text-caption text-neutral-high" data-testid="creation-type-hint">
            {{ $t(presentation.descriptionKey) }}. {{ $t('dialogs.createObservation.typeChangeHint') }}
          </div>
        </div>

        <div v-if="hasField('timeBasis')" class="column q-gutter-xs">
          <div class="text-body2">{{ $t('dialogs.createObservation.manualTimeBasisLabel') }}</div>
          <q-select
            v-model="state.timeBasis"
            data-testid="manual-time-basis"
            :aria-label="$t('dialogs.createObservation.manualTimeBasisLabel')"
            :options="manualTimeBasisOptions"
            emit-value
            map-options
            outlined
            dense
            hide-bottom-space
          />
          <div class="text-caption text-neutral-high">{{ $t('dialogs.createObservation.manualTimeBasisHint') }}</div>
        </div>

        <div v-if="hasField('video')" class="column q-gutter-sm">
          <q-btn
            v-if="!state.videoPath"
            color="primary"
            icon="videocam"
            :label="$t('dialogs.createObservation.selectVideo')"
            outline
            @click="methods.selectVideoFile"
          />
          <div v-else class="row items-center q-gutter-sm">
            <q-icon name="check_circle" color="positive" size="sm" />
            <span class="text-caption text-neutral-high">{{ methods.getVideoFileName(state.videoPath) }}</span>
            <q-btn
              flat
              dense
              round
              icon="close"
              size="sm"
              @click="state.videoPath = null"
            />
          </div>
        </div>

        <div class="column q-gutter-xs">
          <div class="text-body2">
            {{ $t('dialogs.createObservation.namePlaceholder') }}
          </div>
          <q-input
            v-model="state.name"
            outlined
            dense
            hide-bottom-space
            :rules="[validateName]"
          />
        </div>
        <div v-if="hasField('description')" class="column q-gutter-xs">
          <div class="text-body2">
            {{ $t('dialogs.createObservation.descriptionPlaceholder') }}
          </div>
          <q-input
            v-model="state.description"
            outlined
            dense
            type="textarea"
            :rows="4"
            hide-bottom-space
          />
        </div>

        <div v-if="hasField('protocol')" class="column q-gutter-xs">
          <div class="text-body2">
            {{ $t(manualEntry ? 'dialogs.createObservation.protocolChoiceLabel' : 'dialogs.createObservation.protocolLabel') }}
          </div>
          <div v-if="copiesProtocol" class="text-caption text-neutral-high">
            {{ $t('dialogs.createObservation.sourceHint') }}
          </div>
          <q-option-group
            v-if="manualEntry"
            v-model="state.protocolChoice"
            data-testid="manual-protocol-choice"
            :options="protocolChoiceOptions"
            :aria-label="$t('dialogs.createObservation.protocolChoiceLabel')"
            color="primary"
          />
          <q-select
            v-if="copiesProtocol"
            v-model="state.sourceObservationId"
            data-testid="protocol-source"
            :aria-label="$t('dialogs.createObservation.protocolSourceLabel')"
            :placeholder="manualEntry ? $t('dialogs.createObservation.protocolCopyRequired') : undefined"
            :options="protocolOptions"
            option-label="label"
            option-value="value"
            emit-value
            map-options
            outlined
            dense
            hide-bottom-space
            :loading="state.observationsLoading"
            :disable="state.observationsLoading"
          />
          <div
            v-if="!state.observationsLoading && state.observations.length === 0"
            class="text-caption text-grey-7"
          >
            {{ $t('dialogs.createObservation.protocolEmpty') }}
          </div>
        </div>
      </div>
    </DDialogCard>
  </q-dialog>
</template>

<script lang="ts">
import {
  defineComponent,
  reactive,
  nextTick,
  ref,
  onMounted,
  onUnmounted,
  computed,
  watch,
} from 'vue';
import { useI18n } from 'vue-i18n';
import { useDialogPluginComponent, useQuasar } from 'quasar';
import { DDialogCard } from '@lib-improba/components';
import { ObservationModeEnum } from '@services/observations/interface';
import { observationService } from '@services/observations/index.service';
import { protocolHasAtLeastOneCategory } from '@services/observations/protocol.service';
import {
  buildChronicleCreation,
  isManualEntry,
  ObservationModeEnum as CoreObservationModeEnum,
  type ChronicleTimeBasis,
  type ChronicleTypeId,
} from '@actograph/core';
import {
  CHRONICLE_TYPE_ORDER,
  CHRONICLE_TYPE_PRESENTATION,
  type ChronicleCreationField,
} from 'src/chronicle-types/presentation';

/** Les deux énumérations ont les mêmes valeurs, mais TypeScript les distingue. */
const FRONT_MODES: Readonly<Record<CoreObservationModeEnum, ObservationModeEnum>> = {
  [CoreObservationModeEnum.Calendar]: ObservationModeEnum.Calendar,
  [CoreObservationModeEnum.Chronometer]: ObservationModeEnum.Chronometer,
};

export default defineComponent({
  name: 'CreateObservationDialog',
  emits: [...useDialogPluginComponent.emits],
  components: { DDialogCard },
  setup() {
    const $q = useQuasar();
    const { t, locale } = useI18n();
    const { dialogRef, onDialogHide, onDialogOK, onDialogCancel } =
      useDialogPluginComponent();

    const isMounted = ref(true);

    const state = reactive({
      typeId: 'direct' as ChronicleTypeId,
      name: '',
      description: '',
      timeBasis: 'calendar' as ChronicleTimeBasis,
      protocolChoice: 'new' as 'new' | 'copy',
      videoPath: null as string | null,
      sourceObservationId: null as number | null,
      observations: [] as { id: number; name: string }[],
      observationsLoading: false,
      creating: false,
    });

    onMounted(async () => {
      isMounted.value = true;
      state.observationsLoading = true;
      try {
        const observations = await observationService.findAllForCurrentUser();
        state.observations = observations
          .filter((obs) => protocolHasAtLeastOneCategory(obs.protocol))
          .map((obs) => ({
            id: obs.id,
            name: obs.name || t('chronicle.fallbackName', { id: obs.id }),
          }));
      } catch (error) {
        console.error('CreateObservationDialog: failed to load observations', error);
      } finally {
        state.observationsLoading = false;
      }
    });

    onUnmounted(() => {
      isMounted.value = false;
      if (!state.creating && state.videoPath) {
        window.api?.discardMediaFile?.(state.videoPath);
      }
    });

    watch(
      () => state.videoPath,
      (path, previous) => {
        if (previous && previous !== path) window.api?.discardMediaFile?.(previous);
      },
    );

    // Le dialogue suit le registre : les champs affichés sont ceux du type choisi.
    const presentation = computed(() => CHRONICLE_TYPE_PRESENTATION[state.typeId]);
    const hasField = (field: ChronicleCreationField) => presentation.value.creationFields.includes(field);
    /** En saisie manuelle, le protocole se crée ou se copie ; sinon la copie est facultative. */
    const manualEntry = computed(() => isManualEntry(buildChronicleCreation(state.typeId)));
    const copiesProtocol = computed(() =>
      hasField('protocol') && (!manualEntry.value || state.protocolChoice === 'copy'));

    watch(
      () => hasField('video'),
      (hasVideo) => {
        if (!hasVideo) state.videoPath = null;
      },
    );

    const protocolOptions = computed(() => {
      void locale.value;
      return [
        ...(manualEntry.value ? [] : [
          { label: t('dialogs.createObservation.protocolNone'), value: null as number | null },
        ]),
        ...state.observations.map((obs) => ({
          label: obs.name,
          value: obs.id,
        })),
      ];
    });

    const manualTimeBasisOptions = computed(() => [
      { label: t('dialogs.createObservation.manualCalendar'), value: 'calendar' as ChronicleTimeBasis },
      { label: t('dialogs.createObservation.manualChronometer'), value: 'chronometer' as ChronicleTimeBasis },
    ]);

    const protocolChoiceOptions = computed(() => [
      { label: t('dialogs.createObservation.protocolNew'), value: 'new' },
      { label: t('dialogs.createObservation.protocolCopy'), value: 'copy', disable: state.observationsLoading || state.observations.length === 0 },
    ]);

    const typeOptions = computed(() => {
      void locale.value;
      return CHRONICLE_TYPE_ORDER.map((id) => {
        const { icon, color, textColor, longLabelKey, descriptionKey } = CHRONICLE_TYPE_PRESENTATION[id];
        return { value: id, icon, color, textColor, label: t(longLabelKey), description: t(descriptionKey) };
      });
    });

    const validateName = (val: string | null | undefined): boolean | string =>
      Boolean(val && val.trim().length > 0) || t('dialogs.createObservation.nameRequired');

    const handleDialogHide = async () => {
      if (!isMounted.value) return;
      try {
        await nextTick();
        if (!isMounted.value) return;
        if (onDialogHide) onDialogHide();
      } catch (error) {
        console.debug('Dialog hide error (ignored):', error);
      }
    };

    const methods = {
      get isValid(): boolean {
        if (!state.name || state.name.trim().length === 0) return false;
        if (hasField('video') && !state.videoPath) return false;
        // La copie choisie explicitement exige une chronique source disponible.
        if (manualEntry.value && copiesProtocol.value
          && (state.observationsLoading || !state.observations.some((obs) => obs.id === state.sourceObservationId))) return false;
        return true;
      },

      selectVideoFile: async () => {
        if (!window.api || !window.api.showOpenDialog) {
          $q.notify({ type: 'negative', message: t('dialogs.createObservation.electronUnavailable') });
          return;
        }
        try {
          const dialogResult = await window.api.showOpenDialog({
            purpose: 'video',
            filters: [
              { name: t('dialogs.createObservation.videoFiles'), extensions: ['mp4', 'webm', 'ogg', 'mov', 'avi'] },
              { name: t('dialogs.createObservation.allFiles'), extensions: ['*'] },
            ],
          });
          if (dialogResult.canceled || !dialogResult.filePaths || dialogResult.filePaths.length === 0) return;
          if (window.api.discardMediaFile && (!isMounted.value || !hasField('video'))) {
            window.api.discardMediaFile(dialogResult.filePaths[0]);
            return;
          }
          state.videoPath = dialogResult.filePaths[0];
        } catch (error: any) {
          $q.notify({ type: 'negative', message: t('dialogs.createObservation.videoSelectError'), caption: error.message });
        }
      },

      getVideoFileName: (path: string | null): string => {
        if (!path) return '';
        const parts = path.split(/[/\\]/);
        return parts[parts.length - 1] || path;
      },

      onOKClick: () => {
        if (!methods.isValid || state.creating) return;

        const { mode, meta } = buildChronicleCreation(state.typeId, { timeBasis: state.timeBasis });
        const dialogResult: {
          name: string;
          description?: string;
          mode: ObservationModeEnum;
          videoPath?: string;
          sourceObservationId?: number;
          meta?: Record<string, unknown>;
        } = {
          name: state.name.trim(),
          description: (hasField('description') && state.description.trim()) || undefined,
          mode: FRONT_MODES[mode],
          // Le type et ses options de départ, toutes modifiables ensuite.
          meta,
        };

        if (copiesProtocol.value && state.sourceObservationId !== null) {
          dialogResult.sourceObservationId = state.sourceObservationId;
        }

        if (hasField('video') && state.videoPath?.trim()) {
          dialogResult.videoPath = state.videoPath;
        }

        state.creating = true;
        onDialogOK(dialogResult);
      },
    };

    return {
      dialogRef,
      state,
      typeOptions,
      presentation,
      hasField,
      manualEntry,
      copiesProtocol,
      manualTimeBasisOptions,
      protocolChoiceOptions,
      protocolOptions,
      methods,
      handleDialogHide,
      onOKClick: methods.onOKClick,
      onCancelClick: onDialogCancel,
      validateName,
    };
  },
});
</script>
