<template>
  <DPage>
    <template #header><project-header /></template>
    <div class="protocol-workspace full-width q-px-md q-py-sm">
      <h2 class="text-h6 q-my-xs">{{ $t('compare.words') }}</h2>
      <div v-if="!protocol.categories.length" class="column items-center q-pa-lg text-center">
        <q-icon name="mdi-flask-outline" size="64px" />
        <div class="text-h6">{{ $t('projects.noProtocol') }}</div>
        <p class="protocol-hint q-mt-sm">{{ $t('projects.noProtocolHint') }}</p>
        <q-btn
          outline
          no-caps
          color="accent"
          :label="$t('projects.add')"
          @click="editor = { mode: 'add', id: project.id }"
        />
      </div>
      <template v-else>
        <p class="protocol-hint q-mb-xs">{{ $t('projects.merged') }}</p>
        <p class="protocol-hint">{{ $t('projects.kindsHint') }}</p>
        <!-- Categories first: joining them often answers the questions about their observables. -->
        <q-banner v-if="match" rounded class="protocol-ask q-mb-md">
          <template #avatar><q-icon name="mdi-link-variant" size="24px" /></template>
          <match-question :key="match.id" :match="match" :answered="say" />
          <div v-if="total > 1" class="row items-center">
            <q-space />
            <span class="protocol-ask__count">{{ $t('projects.questionOf', { n: position + 1, total }) }}</span>
            <q-btn flat dense no-caps color="accent" :label="$t('projects.nextQuestion')" @click="asked++" />
          </div>
        </q-banner>
        <q-banner v-else-if="question" rounded class="protocol-ask q-mb-md" role="group">
          <template #avatar><q-icon name="mdi-link-variant" size="24px" /></template>
          <i18n-t :keypath="question.key" tag="span" scope="global">
            <template #code
              ><strong>{{ question.node.name }}</strong></template
            >
            <template v-if="question.name !== undefined" #name>{{ question.name }}</template>
            <template v-if="question.count !== undefined" #count>{{ question.count }}</template>
            <template v-if="question.groups !== undefined" #groups>{{ question.groups }}</template>
          </i18n-t>
          <div class="row items-center q-gutter-sm q-mt-xs">
            <q-btn
              v-if="targets(question.node).length"
              unelevated
              no-caps
              class="bg-accent-strong text-white"
              icon-right="mdi-chevron-down"
              :label="$t('projects.yes')"
            >
              <q-menu
                ><q-list dense>
                  <q-item
                    v-for="target in targets(question.node)"
                    :key="target.key"
                    clickable
                    v-close-popup
                    @click="link(question.node, target.key)"
                    ><q-item-section>{{ target.name }}</q-item-section></q-item
                  >
                </q-list></q-menu
              >
            </q-btn>
            <q-btn
              outline
              no-caps
              color="accent"
              :label="$t('projects.apart')"
              @click="link(question.node, 'apart')"
            />
            <template v-if="total > 1">
              <q-space />
              <span class="protocol-ask__count">{{
                $t('projects.questionOf', { n: position + 1, total })
              }}</span>
              <q-btn flat dense no-caps color="accent" :label="$t('projects.nextQuestion')" @click="asked++" />
            </template>
          </div>
        </q-banner>
        <section v-for="part in parts" :key="part.title" class="protocol-part">
          <template v-if="parts.length > 1">
            <h3 class="protocol-part__title">{{ $t('projects.' + part.title) }}</h3>
            <p v-if="part.title === 'some'" class="protocol-hint">{{ $t('projects.someHint') }}</p>
            <p v-if="!part.categories.length" class="protocol-none">{{ $t('projects.nothing') }}</p>
          </template>
          <div v-for="cat in part.categories" :key="cat.key" class="protocol-tree">
            <div class="protocol-row row items-center">
              <q-btn
                flat
                dense
                no-caps
                :icon="folded.has(cat.key) ? 'mdi-chevron-right' : 'mdi-chevron-down'"
                :aria-expanded="!folded.has(cat.key)"
                :label="title(cat)"
                class="text-weight-bold"
                @click="folded.has(cat.key) ? folded.delete(cat.key) : folded.add(cat.key)"
              />
              <q-badge class="protocol-kind" :title="$t('projects.' + cat.kind + 'Hint')">{{
                $t('projects.' + cat.kind)
              }}</q-badge>
              <q-space />
              <q-btn
                v-if="protocol.categories.length > 1"
                flat
                dense
                no-caps
                color="accent"
                class="protocol-join"
                :label="$t('projects.join')"
                :aria-label="$t('projects.joinOf', { name: title(cat) })"
                :disable="busy"
                @click="join(cat.key)"
              />
              <count-menu :node="cat" :ids="cat.ids" />
            </div>
            <div v-if="!folded.has(cat.key)" class="branch">
              <div
                v-for="n in children(cat)"
                :key="n.key"
                class="protocol-row row items-center"
                :class="{ 'q-pl-md': n.link && n.link !== 'apart' }"
              >
                <span class="col protocol-name"
                  ><q-icon v-if="n.link && n.link !== 'apart'" name="mdi-subdirectory-arrow-right" />{{
                    title(n)
                  }}
                  <small v-if="n.link && n.link !== 'apart' && label(n.link) !== n.name">→ {{ label(n.link) }}</small></span
                >
                <q-btn
                  v-if="n.link && n.link !== 'apart'"
                  flat
                  dense
                  no-caps
                  color="accent"
                  :label="$t('projects.cancelLink')"
                  :disable="busy"
                  @click="unlink(n)"
                />
                <count-menu :node="n" :ids="n.ids" :parent-ids="n.category ? cat.ids : undefined" />
              </div>
            </div>
          </div>
        </section>
        <join-dialog v-model="joining" :category="joined" :joined="say" />
      </template>
    </div>
  </DPage>
</template>
<script lang="ts">
import { computed, defineComponent, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ProjectNode, ProjectCategory } from '@actograph/core';
import ProjectHeader from './ProjectHeader.vue';
import CountMenu from './CountMenu.vue';
import JoinDialog from './JoinDialog.vue';
import MatchQuestion from './MatchQuestion.vue';
import type { MatchAnswer } from './use-matches';
import { editor } from 'src/composables/use-projects';
import { view, project, nodeTitle, notice, useProjectData } from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';
export default defineComponent({
  name: 'ProjectProtocolPage',
  components: { ProjectHeader, CountMenu, JoinDialog, MatchQuestion },
  setup() {
    const { save, busy } = useProjectData(),
      { t } = useI18n(),
      { label, name, quotedList } = useProjectFormat();
    const asked = ref(0);
    // One question at a time. The sources include second codings, which are not asked about.
    const total = computed(() => protocol.value.matches.length + protocol.value.pending.length);
    const position = computed(() => asked.value % Math.max(1, total.value));
    const match = computed(() => protocol.value.matches[position.value]);
    const question = computed((): { node: ProjectNode; key: string; name?: string; count?: number; groups?: string } | undefined => {
      const node = protocol.value.pending[position.value - protocol.value.matches.length];
      if (!node) return undefined;
      const main = new Set(view.value.rows.filter((o) => !o.secondOf).map((o) => o.observationId));
      const all = [...new Set(node.sources.map((s) => s.observationId))];
      const ids = all.filter((id) => main.has(id));
      const from = ids.length ? ids : all;
      if (from.length === 1) return { node, key: 'projects.ask', name: name(from[0]) ?? '' };
      const groups = quotedList(
        view.value.groups
          .filter((g) => g.items.some((o) => from.includes(o.observationId)))
          .flatMap((g) => (g.name ? [g.name] : []))
      );
      return groups
        ? { node, key: 'projects.askMany', count: from.length, groups }
        : { node, key: 'projects.askCount', count: from.length };
    });
    const protocol = computed(() => view.value.protocol);
    const parts = computed(() => {
      const { categories } = protocol.value;
      const shared = (c: ProjectCategory) =>
        view.value.groups.length < 2 ||
        view.value.groups.filter((g) => g.items.some((o) => c.ids.includes(o.observationId))).length > 1;
      const some = categories.filter((c) => !shared(c));
      return [
        { title: 'shared', categories: categories.filter(shared) },
        ...(some.length ? [{ title: 'some', categories: some }] : []),
      ];
    });
    const linked = (key: string) =>
      protocol.value.nodes
        .filter((n) => n.link === key)
        .map((n) => ({ ...n, ids: n.sources.map((s) => s.observationId) }));
    const joining = ref(false),
      joined = ref('');
    return {
      editor,
      project,
      protocol,
      match,
      total,
      say: ({ text }: MatchAnswer) => notice(text),
      joining,
      joined,
      join(key: string) {
        joined.value = key;
        joining.value = true;
      },
      parts,
      label,
      folded: reactive(new Set<string>()),
      children: (cat: ProjectCategory) => [
        ...linked(cat.key),
        ...cat.codes.flatMap((n) => [n, ...linked(n.key)]),
      ],
      targets: (n: ProjectNode) =>
        protocol.value.categories.find((c) => c.key === n.category)?.codes.filter((c) => c.key !== n.key) ??
        [],
      busy,
      unlink: (node: ProjectNode) => save({ link: { from: node.key, to: null } }),
      asked,
      position,
      question,
      title: nodeTitle,
      link: async (node: ProjectNode, to: string) => {
        if (!(await save({ link: { from: node.key, to } }))) return;
        const target = protocol.value.nodes.find((n) => n.key === to)?.name ?? '';
        notice(
          to === 'apart'
            ? t('projects.keptApart', { code: node.name })
            : t('projects.matched', { code: node.name, target })
        );
      },
    };
  },
});
</script>
<style lang="scss" scoped>
.protocol-hint {
  margin: 0 0 12px;
  font-size: 0.8125rem;
  line-height: 1.45;
  color: var(--text-muted);
  max-width: 760px;
}
.protocol-ask {
  background: var(--notice-bg);
  color: var(--notice-text);
  border: 1px solid var(--notice-line);
  max-width: 860px;
  line-height: 1.45;
}
.protocol-ask__count {
  font-size: 0.8125rem;
  color: var(--text-muted);
}
.protocol-join {
  font-size: 0.8125rem;
}
.protocol-kind {
  background: color-mix(in srgb, var(--control) 16%, transparent) !important;
  color: var(--text-muted);
}
.protocol-row {
  min-height: 28px;
  gap: 6px;
}
.protocol-tree {
  max-width: 860px;
}
.protocol-name {
  min-width: 0;
  line-height: 1.3;
}
.protocol-who {
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--text-strong);
  padding: 0 4px;
  text-align: right;
}
.protocol-part + .protocol-part {
  margin-top: 24px;
  padding-top: 16px;
  border-top: 1px solid var(--line);
  max-width: 860px;
}
.protocol-part__title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 4px 0;
  font-size: 1rem;
  font-weight: 600;
  line-height: 1.4;
  letter-spacing: normal;
  color: var(--text-strong);
}
.protocol-none {
  padding: 16px;
  border: 1px dashed var(--line);
  border-radius: 8px;
  color: var(--text-muted);
  max-width: 860px;
}
.protocol-link {
  color: var(--text-strong);
  font-size: 0.8125rem;
  font-weight: 500;
  border-radius: 6px;
  flex-shrink: 0;
}
.protocol-link--todo {
  color: var(--accent-text);
  font-weight: 700;
}
:deep(.q-tree__node-header-content) {
  width: 100%;
}
@media (pointer: coarse) {
  .protocol-row {
    min-height: 40px;
  }
}
.branch {
  border-left: 1px solid var(--line);
  margin-left: 14px;
  padding-left: 14px;
}
.protocol-name {
  overflow-wrap: anywhere;
}
</style>
