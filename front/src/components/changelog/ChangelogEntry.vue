<template>
  <article class="changelog-entry">
    <div class="row items-center changelog-entry__meta text-caption text-neutral-high">
      <span class="text-weight-bold">{{ $t('changelog.version', { version: entry.version }) }}</span>
      <time :datetime="entry.date">{{ date }}</time>
      <span v-if="entry.channel === 'test'" class="changelog-entry__badge">
        {{ $t('changelog.testVersion') }}
      </span>
    </div>
    <h3 class="changelog-entry__title">{{ text.title }}</h3>
    <ul class="changelog-entry__list text-body2">
      <li v-for="(line, i) in text.summary" :key="i">{{ line }}</li>
    </ul>
    <q-expansion-item
      v-if="sections.length"
      dense
      dense-toggle
      switch-toggle-side
      :default-opened="detailsOpen"
      :label="$t('changelog.showDetails')"
      :toggle-aria-label="$t('changelog.showDetailsOf', { version: entry.version })"
      header-class="changelog-entry__toggle"
    >
      <section v-for="section in sections" :key="section.kind" class="changelog-entry__section">
        <h4 class="changelog-entry__kind">{{ $t(`changelog.${section.kind}`) }}</h4>
        <ul class="changelog-entry__list text-body2">
          <li v-for="(line, i) in section.lines" :key="i">{{ line }}</li>
        </ul>
      </section>
    </q-expansion-item>
  </article>
</template>

<script lang="ts">
import { computed, defineComponent, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  CHANGELOG_DETAIL_KINDS,
  changelogText,
  type ChangelogEntry as ChangelogEntryData,
} from '@actograph/core';

/** Une version de l'historique. Le texte peut venir du réseau : interpolations seulement. */
export default defineComponent({
  name: 'ChangelogEntry',
  props: {
    entry: { type: Object as PropType<ChangelogEntryData>, required: true },
    /** Montre le détail d'emblée. */
    detailsOpen: { type: Boolean, default: false },
  },
  setup(props) {
    const { locale } = useI18n();
    const text = computed(() => changelogText(props.entry, locale.value));
    // En UTC : la date est un jour, qu'un fuseau à l'ouest ferait reculer.
    const date = computed(() =>
      new Intl.DateTimeFormat(locale.value, { dateStyle: 'long', timeZone: 'UTC' })
        .format(new Date(`${props.entry.date}T00:00:00Z`)));
    const sections = computed(() =>
      CHANGELOG_DETAIL_KINDS
        .map((kind) => ({ kind, lines: text.value.details[kind] ?? [] }))
        .filter(({ lines }) => lines.length > 0));
    return { text, date, sections };
  },
});
</script>

<style scoped lang="scss">
.changelog-entry {
  overflow-wrap: anywhere;

  &__meta {
    gap: 2px 8px;
  }

  &__badge {
    padding: 0 8px;
    border-radius: 999px;
    background: var(--warning-20);
    color: var(--text);
  }

  &__title {
    margin: 2px 0 6px;
    font-size: 1.05rem;
    font-weight: 600;
    line-height: 1.35;
  }

  &__list {
    margin: 0;
    padding-left: 1.25rem;

    li + li {
      margin-top: 4px;
    }
  }

  &__section {
    padding: 4px 0 8px;
  }

  &__kind {
    margin: 0 0 4px;
    font-size: 0.875rem;
    font-weight: 600;
    line-height: 1.4;
  }

  :deep(.changelog-entry__toggle) {
    margin-top: 4px;
    padding-left: 0;
    color: var(--text-link);

    .q-item__section--side {
      min-width: 0;
      padding-right: 4px;
    }
  }
}
</style>
