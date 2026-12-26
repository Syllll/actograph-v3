<template>
  <!-- Un profil par groupe : la part de temps de ses catégories propres. Rien n'est aligné avec un autre groupe. -->
  <div class="own">
    <section v-for="g in view.profiles" :key="g.key ?? 0" class="own__group">
      <h3 class="own__who">{{ group(g.key) }}</h3>
      <div v-for="b in g.bands" :key="b.category" class="own__band">
        <button type="button" class="own__cat" @click="$emit('open', b.category)">
          {{ label(b.category) }}<q-icon name="mdi-chevron-right" size="16px" aria-hidden="true" />
        </button>
        <div class="own__body">
          <div v-for="set in sets(b)" :key="set.key" class="own__set">
            <div v-if="b.category.startsWith('cc')" class="own__bar" aria-hidden="true">
              <span
                v-for="p in set.parts"
                :key="p.code"
                :style="{ width: `${p.mean ?? 0}%`, background: color(p.code) }"
              />
            </div>
            <div class="own__legend">
              <span v-for="p in set.parts" :key="p.code"
                ><i :style="{ background: color(p.code) }" />{{ label(p.code) }}
                <b>{{
                  b.category.startsWith('cc') ? pct(p.mean) : dec(p.mean) + ' ' + $t('projects.perHour')
                }}</b></span
              >
            </div>
            <i18n-t keypath="projects.ownLink" tag="div" scope="global" class="own__note">
              <template #names>{{ nameList(set.ids) }}</template>
              <template #link
                ><router-link :to="{ name: 'project_protocol' }">{{ $t('projects.protocol') }}</router-link></template
              >
            </i18n-t>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue';
import { view } from 'src/composables/use-projects/data';
import { useProjectFormat } from 'src/composables/use-projects/format';
type Band = (typeof view.value.profiles)[number]['bands'][number];
// Only the observables that come from the same chronicles are stacked in one bar.
function sets(band: Band) {
  const result = new Map<string, { key: string; ids: number[]; parts: Band['parts'] }>();
  for (const part of band.parts) {
    const ids = [...part.observationIds].sort((a, b) => a - b);
    const key = ids.join();
    const set = result.get(key) ?? { key, ids, parts: [] };
    set.parts.push(part);
    result.set(key, set);
  }
  return [...result.values()];
}
export default defineComponent({
  emits: ['open'],
  setup: () => ({ view, sets, ...useProjectFormat() }),
});
</script>
<style lang="scss" scoped>
.own__group {
  padding: 12px 0;
  border-bottom: 1px solid var(--line);
  &:first-child {
    padding-top: 4px;
  }
  &:last-child {
    border-bottom: 0;
    padding-bottom: 0;
  }
}
.own__who {
  margin: 0 0 6px;
  font-size: 0.875rem;
  font-weight: 600;
  line-height: 1.4;
  letter-spacing: normal;
  color: var(--text-strong);
}
.own__band {
  display: grid;
  grid-template-columns: 170px 1fr;
  gap: 4px 12px;
  align-items: start;
  padding: 4px 0;
}
.own__cat {
  justify-self: start;
  display: inline-flex;
  align-items: center;
  min-height: 28px;
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  font-size: 0.875rem;
  font-weight: 500;
  text-align: left;
  color: var(--accent-text);
  cursor: pointer;
}
.own__bar {
  display: flex;
  gap: 2px;
  height: 20px;
  margin: 4px 0;
  border-radius: 4px;
  overflow: hidden;
  background: color-mix(in srgb, var(--control) 14%, transparent);
  span {
    height: 100%;
  }
}
.own__legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  font-size: 0.8125rem;
  line-height: 1.5;
  color: var(--text-strong);
  i {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 2px;
    margin-right: 6px;
  }
  b {
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
}
.own__set + .own__set {
  margin-top: 10px;
}
.own__note {
  font-size: 0.8125rem;
  color: var(--text-muted);
  a {
    color: var(--accent-text);
  }
}
@media (max-width: 699px) {
  .own__band {
    grid-template-columns: 1fr;
  }
  .own__cat {
    min-height: 36px;
  }
}
</style>
