<template>
  <div class="active-chronicle">
    <template v-if="observation.sharedState.currentObservation">
      <div class="chronicle-header q-pa-md q-mb-sm">
        <div class="row items-center q-mb-xs">
          <div class="text-h5 text-weight-bold text-primary col">
            {{ observation.sharedState.currentObservation.name }}
          </div>
          <q-btn
            flat
            dense
            no-caps
            color="accent"
            icon="mdi-content-duplicate"
            :label="$t('chronicle.saveAs')"
            class="col-auto q-ml-sm q-px-sm"
            data-testid="copy-active-chronicle"
            @click="chronicleActions.saveAsObservation()"
          >
            <q-tooltip>{{ $t('chronicle.saveAsTooltip') }}</q-tooltip>
          </q-btn>
        </div>
        <div v-if="observation.sharedState.currentObservation.description" class="text-body2 text-grey-8 q-mb-sm">
          {{ observation.sharedState.currentObservation.description }}
        </div>
        <div class="row items-center q-gutter-x-md text-body2 text-grey-7">
          <span>
            <q-icon name="mdi-database" size="xs" class="q-mr-xs" />
            {{ readingsCount }}
            {{
              readingsCount === 1
                ? $t('activeChronicle.readingSingular')
                : $t('activeChronicle.readingPlural')
            }}
          </span>
          <span>
            <q-icon name="mdi-folder-multiple" size="xs" class="q-mr-xs" />
            {{ categoriesCount }}
            {{
              categoriesCount === 1
                ? $t('activeChronicle.categorySingular')
                : $t('activeChronicle.categoryPlural')
            }}
          </span>
          <span>
            <q-icon name="mdi-eye" size="xs" class="q-mr-xs" />
            {{ observablesCount }}
            {{
              observablesCount === 1
                ? $t('activeChronicle.observableSingular')
                : $t('activeChronicle.observablePlural')
            }}
          </span>
          <span v-if="observation.sharedState.currentObservation.updatedAt">
            <q-icon name="mdi-update" size="xs" class="q-mr-xs" />
            {{ $t('activeChronicle.modifiedPrefix') }}
            {{ methods.formatRelativeDate(observation.sharedState.currentObservation.updatedAt) }}
          </span>
          <!-- Le <span> garde l'espacement de la gouttière : la marge propre à q-chip l'écraserait. -->
          <span>
            <chronicle-type-chip clickable class="q-ma-none" />
          </span>
        </div>
        <div v-if="!compactWorkspace" class="row q-gutter-sm q-mt-md">
          <q-btn
            v-for="step in navSteps"
            :key="step.key"
            :icon="step.icon"
            :label="step.btnLabel"
            :class="step.secondary ? 'col-auto cta-btn-secondary' : 'col cta-btn'"
            :outline="!step.secondary"
            :flat="step.secondary"
            color="accent"
            no-caps
            :disable="step.disabled"
            @click="chronicleNav.navigateTo(step)"
          >
            <q-tooltip v-if="step.tooltip">{{ step.tooltip }}</q-tooltip>
          </q-btn>
        </div>
      </div>
    </template>
  </div>
</template>

<script lang="ts">
import { defineComponent, computed } from 'vue';
import { compactWorkspace } from 'src/composables/use-drawer';
import { useI18n } from 'vue-i18n';
import { useObservation } from 'src/composables/use-observation';
import { useChronicleActions } from 'src/composables/use-chronicle-actions';
import { useChronicleNavigation } from 'src/composables/use-chronicle-navigation';
import { ProtocolItemTypeEnum } from '@services/observations/interface';
import { relativeDay } from '@lib-improba/utils/date-format.utils';
import ChronicleTypeChip from 'src/components/chronicle-type/ChronicleTypeChip.vue';

export default defineComponent({
  name: 'ActiveChronicle',
  components: { ChronicleTypeChip },
  setup() {
    const observation = useObservation();
    const chronicleNav = useChronicleNavigation();
    const chronicleActions = useChronicleActions();
    const { t, locale } = useI18n();

    const readingsCount = computed(() => {
      return observation.readings.sharedState.currentReadings.length;
    });

    const categoriesCount = computed(() => {
      const protocol = observation.protocol.sharedState.currentProtocol;
      if (!protocol || !protocol._items) return 0;
      return protocol._items.filter(
        (item: any) => item.type === ProtocolItemTypeEnum.Category,
      ).length;
    });

    const observablesCount = computed(() => {
      const protocol = observation.protocol.sharedState.currentProtocol;
      if (!protocol || !protocol._items) return 0;
      let count = protocol._items.filter(
        (item: any) => item.type === ProtocolItemTypeEnum.Observable,
      ).length;
      protocol._items.forEach((item: any) => {
        if (item.type === ProtocolItemTypeEnum.Category && item.children) {
          count += item.children.filter(
            (child: any) => child.type === ProtocolItemTypeEnum.Observable,
          ).length;
        }
      });
      return count;
    });

    const navSteps = computed(() => {
      void locale.value;
      const btnLabels: Record<string, string> = {
        protocol: t('chronicle.ctaProtocol'),
        observation: t('chronicle.ctaObservation'),
        graph: t('chronicle.ctaGraph'),
        statistics: t('chronicle.ctaStatistics'),
        atelier: t('chronicle.ctaAtelier'),
      };
      return chronicleNav.steps.value.map(step => ({
        ...step,
        btnLabel: btnLabels[step.key] ?? step.label,
      }));
    });

    const methods = {
      formatRelativeDate(dateString: string | Date | undefined): string {
        if (!dateString) return '';
        return relativeDay(typeof dateString === 'string' ? dateString : dateString.toISOString());
      },
    };

    return {
      observation,
      chronicleNav,
      chronicleActions,
      readingsCount,
      categoriesCount,
      observablesCount,
      compactWorkspace,
      navSteps,
      methods,
    };
  },
});
</script>

<style lang="scss" scoped>
.active-chronicle {
  .chronicle-header {
    background: var(--tint);
    border-left: 4px solid var(--text-strong);
    border-radius: 0.5rem;
    box-shadow: 0 2px 4px rgba(0, 0, 0, 0.05);
  }

  .cta-btn {
    background: var(--surface);
    border-radius: 0.5rem;
    font-weight: 500;
  }
}
</style>
