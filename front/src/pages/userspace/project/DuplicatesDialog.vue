<template>
  <q-dialog
    :model-value="modelValue && !!groups.length"
    class="actograph-dialog"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <DDialogCard
      :title="$t('projects.dupTitle')"
      :cancel-label="$t('projects.dupClose')"
      @cancel="$emit('update:modelValue', false)"
    >
      <p>{{ $t('projects.dupIntro') }}</p>
      <section v-for="g in groups" :key="g.key" class="dup-group">
        <div class="dup-row">
          <h3 class="col">{{ g.title }}</h3>
          <q-btn v-if="g.into" v-bind="removal(g.into)" @click="remove(g.into)" />
        </div>
        <ul>
          <li v-for="id in g.ids" :key="id" class="dup-row">
            <span class="col">
              <button type="button" class="dup-name" @click="open(id)">{{ name(id) }}</button>
              <span v-if="g.partial.includes(id)" class="dup-note">{{ $t('projects.dupPartial') }}</span>
            </span>
            <q-btn v-bind="removal(id)" @click="remove(id)" />
          </li>
        </ul>
      </section>
      <p class="dup-note">{{ $t('projects.dupSecond') }}</p>
    </DDialogCard>
  </q-dialog>
</template>
<script lang="ts">
import { computed, defineComponent } from 'vue';
import { useI18n } from 'vue-i18n';
import { projectDuplicateGroups } from '@actograph/core';
import { DDialogCard } from '@lib-improba/components/app/modals';
import { useProjects } from 'src/composables/use-projects';
import { notice, snapshot } from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';

/** Which chronicles hold the same readings, and how to keep only one of them. */
export default defineComponent({
  components: { DDialogCard },
  props: { modelValue: Boolean },
  emits: ['update:modelValue'],
  setup(_, { emit }) {
    const { t } = useI18n(),
      p = useProjects(),
      { name } = useProjectFormat();
    const groups = computed(() =>
      projectDuplicateGroups(snapshot.value?.duplicates ?? []).map((g) =>
        g.kind === 'same'
          ? { key: 'same' + g.ids[0], title: t('projects.dupSame', g.ids.length), ids: g.ids, into: 0, partial: [] as number[] }
          : { ...g, key: 'inside' + g.into, title: t('projects.dupInside', { name: name(g.into) }) }
      )
    );
    async function remove(id: number) {
      const removed = name(id);
      if (await p.save({ remove: [id] })) {
        notice(t('projects.detached', { name: removed }));
        if (!groups.value.length) emit('update:modelValue', false);
      }
    }
    function open(id: number) {
      emit('update:modelValue', false);
      void p.openChronicle(id);
    }
    const removal = (id: number) => ({
      flat: true,
      dense: true,
      noCaps: true,
      label: t('projects.detachOk'),
      'aria-label': t('projects.dupRemove', { name: name(id) }),
      disable: p.busy.value,
    });
    return { groups, name, remove, removal, open };
  },
});
</script>
<style lang="scss" scoped>
.dup-group {
  border-top: 1px solid var(--line);
  padding: 8px 0;
  h3 {
    margin: 0;
    font-size: 0.875rem;
    font-weight: 600;
    line-height: 1.4;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0 0 0 12px;
  }
}
.dup-row {
  display: flex;
  align-items: center;
  gap: 8px;
  overflow-wrap: anywhere;
}
.dup-name {
  border: 0;
  background: none;
  padding: 6px 0;
  font: inherit;
  text-align: left;
  text-decoration: underline;
  color: var(--text-strong);
  cursor: pointer;
}
.dup-note {
  font-size: 0.8125rem;
  color: var(--text-muted);
}
.dup-name + .dup-note {
  margin-left: 8px;
}
</style>
