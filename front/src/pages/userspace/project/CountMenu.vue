<template>
  <div class="row items-center">
    <q-btn
      flat
      dense
      no-caps
      class="count-menu"
      :aria-label="node.name + ' ' + count"
      :label="count"
      @click.stop
    >
      <q-menu max-width="92vw"
        ><q-list dense>
          <q-item v-for="o in all" :key="o.observationId">
            <q-item-section side
              ><q-icon
                :name="ids.includes(o.observationId) ? 'mdi-check' : 'mdi-minus'"
                :aria-label="$t(ids.includes(o.observationId) ? 'projects.present' : 'projects.absent')"
                role="img"
            /></q-item-section>
            <q-item-section>{{ o.source.name }} {{ original(o.observationId) }}</q-item-section>
          </q-item>
        </q-list></q-menu
      >
    </q-btn>
    <q-btn
      flat
      dense
      no-caps
      v-if="peers.length || node.link || pending || canSplit"
      icon-right="mdi-chevron-down"
      :aria-label="$t('projects.match', { name: node.name })"
      :label="node.link === 'apart' ? $t('projects.separate') : pending ? $t('projects.link') : undefined"
      @click.stop
    >
      <q-menu max-width="92vw"
        ><q-list dense>
          <q-item-label header>{{ $t('projects.match', { name: node.name }) }}</q-item-label>
          <q-item v-for="other in peers" :key="other.key" clickable v-close-popup @click="link(other.key)"
            ><q-item-section
              >{{ other.name }}<q-item-label caption>{{ where(other) }}</q-item-label></q-item-section
            ></q-item
          >
          <q-item v-if="node.link" clickable v-close-popup @click="link(sameName?.key ?? null)"
            ><q-item-section>{{
              $t(
                node.link !== 'apart'
                  ? 'projects.undo'
                  : sameName
                  ? 'projects.rejoin'
                  : 'projects.reconsider'
              )
            }}</q-item-section></q-item
          >
          <q-item v-if="pending" clickable v-close-popup @click="link('apart')"
            ><q-item-section>{{ $t('projects.apart') }}</q-item-section></q-item
          >
          <q-item v-if="canSplit" clickable v-close-popup @click="split"
            ><q-item-section>{{ $t('projects.split') }}</q-item-section></q-item
          >
        </q-list></q-menu
      >
    </q-btn>
  </div>
</template>
<script lang="ts">
import { computed, defineComponent, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import { projectName, type ProjectNode } from '@actograph/core';
import { project, view, useProjectData } from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';
import { askDialog } from 'src/utils/dialog-promise';
export default defineComponent({
  props: {
    node: { type: Object as PropType<ProjectNode>, required: true },
    ids: { type: Array as PropType<number[]>, required: true },
    parentIds: Array as PropType<number[]>,
  },
  setup(props) {
    const { t } = useI18n(),
      { save } = useProjectData(),
      { name } = useProjectFormat();
    const all = computed(() =>
      view.value.rows.filter(
        (o) => !o.secondOf && (!props.parentIds || props.parentIds.includes(o.observationId))
      )
    );
    const peers = computed(() => {
      const { node } = props;
      const categories = view.value.protocol.categories;
      if (node.category)
        return (
          categories.find((c) => c.key === node.category)?.codes.filter((c) => c.key !== node.key) ?? []
        );
      const sources = (key: string) =>
        view.value.protocol.nodes
          .filter((n) => n.key === key || n.link === key)
          .flatMap((n) => n.sources.map((s) => s.observationId));
      const owned = new Set(sources(node.key));
      return categories.filter(
        (c) => c.kind === node.kind && c.key !== node.key && !sources(c.key).some((id) => owned.has(id))
      );
    });
    const sameName = computed(() =>
      props.node.link === 'apart'
        ? peers.value.find((n) => projectName(n.name) === projectName(props.node.name))
        : undefined
    );
    async function split() {
      const base = project.value;
      const items = [...new Set(props.node.sources.map((s) => s.observationId))].map((id) => ({
        label: name(id) || props.node.name,
        value: id,
      }));
      const ids = await askDialog<number[]>({
        title: t('projects.split'),
        message: props.node.name,
        cancel: t('dialogs.cancel'),
        options: {
          type: 'checkbox',
          items,
          model: [],
          isValid: (v) => v.length > 0 && v.length < items.length,
        },
      });
      if (ids) await save({ split: { key: props.node.key, observationIds: ids } }, base);
    }
    return {
      all,
      peers,
      sameName,
      canSplit: computed(() => new Set(props.node.sources.map((s) => s.observationId)).size > 1),
      split,
      where: (n: ProjectNode) => n.sources.map((s) => name(s.observationId)).join(', '),
      original: (id: number) =>
        props.node.sources
          .filter((s) => s.observationId === id && s.name !== props.node.name)
          .map((s) => s.name)
          .join(', '),
      count: computed(() => t('projects.outOf', { n: props.ids.length, total: all.value.length })),
      pending: computed(() => view.value.protocol.pending.some((n) => n.key === props.node.key)),
      link: (to: string | null) => save({ link: { from: props.node.key, to } }),
    };
  },
});
</script>
<style scoped>
.count-menu {
  min-width: 68px;
  font-size: 0.8125rem;
  color: var(--text-muted);
}
</style>
