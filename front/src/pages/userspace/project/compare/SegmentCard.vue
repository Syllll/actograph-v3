<template>
  <div class="seg-card" role="status">
    <template v-if="segment">
      <span
        class="seg-card__swatch"
        :style="{ background: own.color(picked.row, segment.code) }"
      />
      <div class="col seg-card__text">
        <div class="text-weight-medium">
          {{
            $t('projects.segmentTitle', {
              code: label(segment.code),
              duration: fd(counted),
            })
          }}
          <span v-if="noted" class="text-weight-regular">{{
            $t('projects.notedAs', { name: noted })
          }}</span>
        </div>
        <div class="seg-card__sub">
          {{
            $t('projects.segmentWhere', {
              chronicle: picked.row.source.name,
              time: when,
            })
          }}
        </div>
      </div>
      <div
        v-if="segments.length > 1"
        class="row items-center no-wrap seg-card__pager"
      >
        <q-btn
          flat
          round
          dense
          icon="mdi-chevron-left"
          :aria-label="$t('projects.previousSegment')"
          :disable="page <= 1"
          @click="page--"
        />
        <span>{{ page }} / {{ segments.length }}</span>
        <q-btn
          flat
          round
          dense
          icon="mdi-chevron-right"
          :aria-label="$t('projects.nextSegment')"
          :disable="page >= segments.length"
          @click="page++"
        />
      </div>
      <q-btn
        unelevated
        no-caps
        dense
        class="bg-accent-strong text-white q-px-md"
        :label="$t('compare.openChron')"
        @click="p.openChronicle(picked.row.observationId)"
      />
    </template>
    <div v-else class="col">{{ $t('projects.noData') }}</div>
    <q-btn
      flat
      round
      dense
      icon="mdi-close"
      :aria-label="$t('compare.close')"
      @click="$emit('close')"
    />
  </div>
</template>
<script lang="ts">
import { computed, defineComponent, ref, watch, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ProjectRow } from '@actograph/core';
import { useProjects } from 'src/composables/use-projects';
import { useProjectFormat } from 'src/composables/use-projects/format';
import type { ChronicleDisplay } from '../graph/chronicle';
import { recordedName } from '../graph/layout';

export interface PickedSegment {
  row: ProjectRow;
  category: string;
  index: number;
}
/** The moment touched on a graph: what, how long, when. */
export default defineComponent({
  props: {
    picked: { type: Object as PropType<PickedSegment>, required: true },
    own: { type: Object as PropType<ChronicleDisplay>, required: true },
  },
  emits: ['close'],
  setup(props) {
    const { locale } = useI18n(),
      format = useProjectFormat();
    const page = ref(1);
    watch(
      () => props.picked,
      ({ index }) => (page.value = index + 1),
      { immediate: true }
    );
    const segments = computed(
      () => props.picked.row.segments[props.picked.category] ?? []
    );
    const segment = computed(() => segments.value[page.value - 1]);
    const counted = computed(() => {
      const { row } = props.picked,
        s = segment.value;
      return s ? row.time(s.end) - row.time(s.start) : 0;
    });
    // The name under which it was recorded, when it was counted with another observable.
    const noted = computed(() => {
      const s = segment.value,
        name = s && recordedName(props.picked.row, s);
      return name && name !== format.label(s.code) ? name : '';
    });
    const when = computed(() => {
      const { source } = props.picked.row,
        s = segment.value;
      if (!s) return '';
      return source.timeZone === null || source.startMs == null
        ? format.fd(s.start)
        : new Date(source.startMs + s.start).toLocaleTimeString(locale.value, {
            timeZone: source.timeZone || undefined,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          });
    });
    return {
      ...format,
      p: useProjects(),
      page,
      segments,
      segment,
      counted,
      noted,
      when,
    };
  },
});
</script>
<style lang="scss" scoped>
.seg-card {
  position: sticky;
  bottom: 10px;
  z-index: 3;
  width: min(600px, calc(100% - 24px));
  margin: 0 auto 10px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 8px 10px 14px;
  background: var(--surface);
  color: var(--text-strong);
  border: 1px solid var(--line);
  border-radius: 10px;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.18);
  font-size: 0.875rem;
  line-height: 1.35;
  &__swatch {
    width: 14px;
    height: 32px;
    border-radius: 3px;
    flex: none;
    box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.25);
  }
  &__text {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  &__sub {
    font-size: 0.75rem;
    color: var(--text-muted);
  }
  &__pager {
    flex: none;
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
  }
  @media (max-width: 599px) {
    flex-wrap: wrap;
    &__text {
      flex: 1 1 calc(100% - 80px);
    }
    &__pager {
      margin-right: auto;
    }
  }
}
</style>
