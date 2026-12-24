<template>
  <q-dialog
    ref="dialogRef"
    class="actograph-dialog"
    data-testid="convert-type-dialog"
    :aria-label="$t('chronicleTypes.convert.title')"
    :persistent="state.converting"
    @hide="onDialogHide"
  >
    <DDialogCard :title="$t('chronicleTypes.convert.title')" size="md">
      <div class="column q-gutter-y-md">
        <div class="row items-center q-gutter-x-sm">
          <span class="text-body2">{{ $t('chronicleTypes.convert.currentType') }}</span>
          <chronicle-type-chip size="md" class="q-my-none" />
        </div>

        <div
          v-if="!canConvert"
          class="convert-dialog__message"
          role="alert"
          data-testid="convert-type-locked"
        >
          {{ $t(lockedTextKey) }}
        </div>

        <q-list
          ref="listRef"
          bordered
          separator
          class="rounded-borders"
          role="radiogroup"
          :aria-label="$t('chronicleTypes.convert.choose')"
          @keydown.down.prevent="moveSelection(1)"
          @keydown.right.prevent="moveSelection(1)"
          @keydown.up.prevent="moveSelection(-1)"
          @keydown.left.prevent="moveSelection(-1)"
          @keydown.space.prevent
        >
          <q-item
            v-for="row in rows"
            :key="row.id"
            clickable
            :class="{ 'convert-dialog__option--refused': !row.allowed }"
            :disable="state.converting"
            :aria-disabled="!row.allowed || state.converting ? 'true' : undefined"
            :active="state.target === row.id"
            active-class="convert-dialog__option--selected"
            :tabindex="row.id === tabbableId ? 0 : -1"
            role="radio"
            :aria-checked="state.target === row.id ? 'true' : 'false'"
            :data-testid="`convert-type-${row.id}`"
            @focus="state.focused = row.id"
            @click="select(row)"
          >
            <q-item-section avatar>
              <q-avatar size="34px" :icon="row.icon" :color="row.color" :text-color="row.textColor" />
            </q-item-section>
            <q-item-section>
              <q-item-label class="text-weight-medium">{{ $t(row.longLabelKey) }}</q-item-label>
              <q-item-label caption>{{ $t(row.descriptionKey) }}</q-item-label>
              <q-item-label v-if="row.reasonKey" caption class="convert-dialog__reason">
                {{ $t(row.reasonKey) }}
              </q-item-label>
            </q-item-section>
            <q-item-section side aria-hidden="true">
              <q-icon
                :name="!row.allowed
                  ? 'mdi-lock-outline'
                  : state.target === row.id ? 'mdi-radiobox-marked' : 'mdi-radiobox-blank'"
              />
            </q-item-section>
          </q-item>
        </q-list>

        <template v-if="selectedPlan?.allowed">
          <div v-if="choosesTimeBasis" class="column q-gutter-y-xs">
            <div class="text-body2">{{ $t('dialogs.createObservation.manualTimeBasisLabel') }}</div>
            <q-option-group
              v-model="state.timeBasis"
              data-testid="convert-type-time-basis"
              :aria-label="$t('dialogs.createObservation.manualTimeBasisLabel')"
              :options="timeBasisOptions"
              :disable="state.converting"
              color="primary"
              dense
            />
          </div>

          <div v-if="asksVideo" class="row items-center q-gutter-sm" data-testid="convert-type-video-file">
            <template v-if="state.videoPath">
              <q-icon name="check_circle" color="positive" size="sm" />
              <span class="text-caption text-neutral-high">{{ videoName }}</span>
            </template>
            <q-btn
              color="primary"
              icon="videocam"
              outline
              no-caps
              :label="$t(state.videoPath ? 'observation.selectNewVideoFile' : 'dialogs.createObservation.selectVideo')"
              :disable="state.converting"
              @click="selectVideo"
            />
            <span v-if="!state.videoPath" class="text-caption text-neutral-high">
              {{ $t('chronicleTypes.convert.videoRequired') }}
            </span>
          </div>
        </template>

        <!-- Toujours présent : une zone créée avec son contenu ne serait pas annoncée. -->
        <div class="convert-dialog__live" aria-live="polite" data-testid="convert-type-live">
          <div v-if="selectedPlan?.allowed" class="convert-dialog__plan">
            <div class="row q-col-gutter-md">
              <div class="col-12 col-sm-6" data-testid="convert-type-kept">
                <div class="text-weight-medium q-mb-xs">
                  <q-icon name="mdi-check-circle-outline" color="positive" />
                  {{ $t('chronicleTypes.convert.keptTitle') }}
                </div>
                <div v-for="key in keptTextKeys" :key="key" class="text-body2">{{ $t(key) }}</div>
              </div>
              <div class="col-12 col-sm-6" data-testid="convert-type-effects">
                <div class="text-weight-medium q-mb-xs">
                  <q-icon name="mdi-swap-horizontal" color="primary" />
                  {{ $t('chronicleTypes.convert.changesTitle') }}
                </div>
                <div v-for="key in effectTextKeys" :key="key" class="text-body2">{{ $t(key) }}</div>
              </div>
            </div>
            <div class="text-caption text-neutral-high q-mt-sm" data-testid="convert-type-reversible">
              {{ $t(selectedPlan.reversible
                ? 'chronicleTypes.convert.reversible'
                : 'chronicleTypes.convert.irreversible') }}
            </div>
          </div>
        </div>

        <div
          v-if="state.refusalKey"
          class="convert-dialog__message"
          role="alert"
          data-testid="convert-type-refusal"
        >
          {{ $t('chronicleTypes.convert.refused') }} {{ $t(state.refusalKey) }}
        </div>
      </div>

      <template #actions>
        <DCancelBtn :label="$t('dialogs.cancel')" :disable="state.converting" @click="onDialogCancel" />
        <DSubmitBtn
          data-testid="convert-type-confirm"
          :label="$t('chronicleTypes.convert.submit')"
          :disable="!canSubmit"
          :loading="state.converting"
          @click="convert"
        />
      </template>
    </DDialogCard>
  </q-dialog>
</template>

<script lang="ts">
/**
 * « Changer le type de la chronique » : seule porte pour changer le type de la
 * chronique ouverte. Possibilités, raisons et effets viennent du plan de
 * conversion (`@actograph/core`), libellés et icônes de la présentation : le
 * dialogue ne connaît aucun type en particulier.
 */
import { computed, defineComponent, nextTick, onUnmounted, reactive, ref, watch, type ComponentPublicInstance } from 'vue';
import { useI18n } from 'vue-i18n';
import { useDialogPluginComponent, useQuasar } from 'quasar';
import { DCancelBtn, DDialogCard, DSubmitBtn } from '@lib-improba/components';
import {
  getChronicleTypeDefinition,
  readChronicleFacts,
  type ChronicleTimeBasis,
  type ChronicleTypeId,
} from '@actograph/core';
import {
  CONVERSION_EFFECT_TEXT_KEYS,
  CONVERSION_LOCKED_TEXT_KEY,
  CONVERSION_NO_EFFECT_TEXT_KEY,
  conversionRefusalTextKey,
} from 'src/chronicle-types/conversion-texts';
import { CHRONICLE_TYPE_ORDER, CHRONICLE_TYPE_PRESENTATION } from 'src/chronicle-types/presentation';
import { useChronicleType } from 'src/chronicle-types/use-chronicle-type';
import { useChronicleNavigation } from 'src/composables/use-chronicle-navigation';
import { useObservation } from 'src/composables/use-observation';
import { discardVideoFile, useVideoFilePicker, videoFileName } from 'src/composables/use-video-file-picker';
import ChronicleTypeChip from './ChronicleTypeChip.vue';

/** Aucune conversion n'y touche (voir `planChronicleConversion`). */
const KEPT_TEXT_KEYS = [
  'chronicleTypes.convert.kept.protocol',
  'chronicleTypes.convert.kept.readings',
  'chronicleTypes.convert.kept.graph',
];

const TIME_BASIS_LABEL_KEYS: Readonly<Record<ChronicleTimeBasis, string>> = {
  calendar: 'dialogs.createObservation.manualCalendar',
  chronometer: 'dialogs.createObservation.manualChronometer',
};
const TIME_BASES = Object.keys(TIME_BASIS_LABEL_KEYS) as ChronicleTimeBasis[];

export default defineComponent({
  name: 'ConvertChronicleDialog',
  components: { ChronicleTypeChip, DCancelBtn, DDialogCard, DSubmitBtn },
  emits: [...useDialogPluginComponent.emits],
  setup() {
    const $q = useQuasar();
    const { t } = useI18n();
    const { dialogRef, onDialogHide, onDialogOK, onDialogCancel } = useDialogPluginComponent();
    const { sharedState } = useObservation();
    const { type, canConvert, planConversion, convertTo } = useChronicleType();
    const { openPreferredScreen } = useChronicleNavigation();
    const { pickVideoFile } = useVideoFilePicker();

    const listRef = ref<ComponentPublicInstance | null>(null);
    const currentTimeBasis = () => readChronicleFacts(sharedState.currentObservation).timeBasis;

    const state = reactive({
      target: null as ChronicleTypeId | null,
      /** Dernière option mise au point, possible ou non. */
      focused: null as ChronicleTypeId | null,
      /** La base actuelle, sauf autre choix explicite. */
      timeBasis: currentTimeBasis(),
      videoPath: null as string | null,
      converting: false,
      refusalKey: null as string | null,
    });

    const rows = computed(() => CHRONICLE_TYPE_ORDER
      .filter((id) => id !== type.value)
      .map((id) => {
        const plan = planConversion(id);
        const possible = !!plan?.allowed;
        return {
          id,
          ...CHRONICLE_TYPE_PRESENTATION[id],
          allowed: canConvert.value && possible,
          // Chronique verrouillée : la raison, commune, est affichée au-dessus.
          reasonKey: canConvert.value && !possible ? conversionRefusalTextKey(plan) : null,
        };
      }));
    type Row = (typeof rows.value)[number];

    /** Un seul arrêt de tabulation pour la liste, comme des boutons radio. */
    const tabbableId = computed(() => state.focused ?? state.target
      ?? (rows.value.find((row) => row.allowed) ?? rows.value[0])?.id);

    const options = computed(() => ({ timeBasis: state.timeBasis, videoPath: state.videoPath }));
    const selectedPlan = computed(() =>
      state.target && canConvert.value ? planConversion(state.target, options.value) : null);

    /** Dates ou durées : seulement si le type laisse le choix et que la chronique le permet encore. */
    const choosesTimeBasis = computed(() => {
      const target = state.target;
      return !!target
        && getChronicleTypeDefinition(target).timeBasis === 'any'
        && TIME_BASES.every((timeBasis) => planConversion(target, { timeBasis })?.allowed);
    });
    const timeBasisOptions = computed(() =>
      TIME_BASES.map((value) => ({ value, label: t(TIME_BASIS_LABEL_KEYS[value]) })));

    /** Reste vrai une fois le fichier choisi. */
    const asksVideo = computed(() => !!state.target
      && !!planConversion(state.target, { timeBasis: state.timeBasis })?.needsVideoFile);

    const effectTextKeys = computed(() =>
      selectedPlan.value?.effects.length
        ? selectedPlan.value.effects.map((effect) => CONVERSION_EFFECT_TEXT_KEYS[effect])
        : [CONVERSION_NO_EFFECT_TEXT_KEY]);
    const canSubmit = computed(() => !!selectedPlan.value?.patch && !state.converting);

    const setVideo = (path: string | null) => {
      if (state.videoPath !== path) discardVideoFile(state.videoPath);
      state.videoPath = path;
    };

    const select = (row: Row) => {
      if (!row.allowed || state.converting) return;
      state.refusalKey = null;
      if (state.target !== row.id) setVideo(null);
      state.target = row.id;
      state.timeBasis = currentTimeBasis();
    };

    /**
     * Flèches : met au point l'option suivante ou précédente, et la sélectionne
     * si elle est possible. Une option refusée est atteinte sans être
     * sélectionnée, pour que sa raison soit lue.
     */
    const moveSelection = async (step: 1 | -1) => {
      const candidates = rows.value;
      if (!candidates.length || state.converting) return;
      const from = Math.max(0, candidates.findIndex((row) => row.id === tabbableId.value));
      const next = candidates[(from + step + candidates.length) % candidates.length];
      state.focused = next.id;
      select(next);
      await nextTick();
      (listRef.value?.$el as HTMLElement | undefined)
        ?.querySelector<HTMLElement>(`[data-testid="convert-type-${next.id}"]`)?.focus();
    };

    let mounted = true;
    const selectVideo = async () => {
      const target = state.target;
      const path = await pickVideoFile();
      if (!path) return;
      // Le dialogue ou la cible a changé pendant le choix : fichier inutile.
      if (!mounted || state.target !== target || !asksVideo.value) discardVideoFile(path);
      else setVideo(path);
    };

    onUnmounted(() => {
      mounted = false;
      // Sans effet sur un fichier joint par la conversion.
      if (!state.converting) discardVideoFile(state.videoPath);
    });

    // Chronique fermée ou remplacée : ce dialogue ne la concerne plus.
    watch(() => sharedState.currentObservation?.id, () => onDialogCancel());

    const convert = async () => {
      if (!state.target || !canSubmit.value) return;
      const observationId = sharedState.currentObservation?.id;
      const { target } = state;
      state.refusalKey = null;
      state.converting = true;
      try {
        const result = await convertTo(target, options.value);
        // Une autre chronique est ouverte : rien à présenter ni à ouvrir.
        if (sharedState.currentObservation?.id !== observationId) return;
        if (result.status === 'done') {
          $q.notify({
            type: 'positive',
            message: t('chronicleTypes.convert.success', { type: t(CHRONICLE_TYPE_PRESENTATION[target].longLabelKey) }),
          });
          onDialogOK();
          await openPreferredScreen();
        } else if (result.status === 'refused') {
          state.refusalKey = conversionRefusalTextKey(canConvert.value ? result.plan : null);
        } else {
          $q.notify({
            type: 'negative',
            message: t('chronicleTypes.convert.error'),
            caption: result.error instanceof Error ? result.error.message : undefined,
          });
        }
      } finally {
        state.converting = false;
        if (!mounted) discardVideoFile(state.videoPath);
      }
    };

    return {
      dialogRef,
      onDialogHide,
      onDialogCancel,
      listRef,
      state,
      canConvert,
      lockedTextKey: CONVERSION_LOCKED_TEXT_KEY,
      keptTextKeys: KEPT_TEXT_KEYS,
      rows,
      tabbableId,
      selectedPlan,
      choosesTimeBasis,
      timeBasisOptions,
      asksVideo,
      videoName: computed(() => videoFileName(state.videoPath)),
      effectTextKeys,
      canSubmit,
      select,
      moveSelection,
      selectVideo,
      convert,
    };
  },
});
</script>

<style lang="scss" scoped>
.convert-dialog__option--selected {
  color: inherit;
  background: color-mix(in srgb, var(--accent) 12%, transparent);
}

// Refusée mais atteignable au clavier : même aspect qu'un élément désactivé.
.convert-dialog__option--refused {
  opacity: 0.6;
  cursor: not-allowed !important;
}

.convert-dialog__live:empty {
  margin-top: 0;
}

.convert-dialog__reason {
  color: inherit;
}

.convert-dialog__plan,
.convert-dialog__message {
  padding: 12px 16px;
  border-radius: 8px;
  background: var(--neutral-low, rgba(0, 0, 0, 0.04));
}

.convert-dialog__message {
  border-left: 3px solid var(--accent);
}
</style>
