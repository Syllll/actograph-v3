<template>
  <div class="match" role="group" :aria-label="words.text(match)">
    <p>{{ words.text(match) }}</p>
    <ul>
      <li v-for="place in words.places(match)" :key="place.key">{{ place.text }}</li>
    </ul>
    <q-btn
      outline
      no-caps
      :label="$t(match.kind === 'same' ? 'projects.yesTogether' : 'projects.yesNamed')"
      :disable="busy"
      @click="yes"
    />
    <q-btn outline no-caps :label="$t('projects.noTogether')" :disable="busy" @click="no" />
    <join-dialog
      v-model="choosing"
      :category="match.nodes[0].key"
      :proposed="match.nodes.map((n) => n.key)"
      :joined="answered"
    />
  </div>
</template>
<script lang="ts">
import { defineComponent, ref, type PropType } from 'vue';
import type { ProjectMatch } from '@actograph/core';
import { useProjectData } from 'src/composables/use-projects/data';
import { useMatches, type MatchAnswer } from './use-matches';
import JoinDialog from './JoinDialog.vue';

/** "Are these the same thing?" Nothing changes before the answer. */
export default defineComponent({
  components: { JoinDialog },
  props: {
    match: { type: Object as PropType<ProjectMatch>, required: true },
    /** A function, not an event: the answer often removes this question first. */
    answered: { type: Function as PropType<(answer: MatchAnswer) => void>, required: true },
  },
  setup(props) {
    const words = useMatches();
    const choosing = ref(false);
    return {
      busy: useProjectData().busy,
      words,
      choosing,
      async yes() {
        if (props.match.kind !== 'same') {
          choosing.value = true;
          return;
        }
        const { answered } = props;
        const answer = await words.join(props.match.nodes, props.match.nodes[0]);
        if (answer) answered(answer);
      },
      async no() {
        const { answered } = props;
        const answer = await words.keep(props.match);
        if (answer) answered(answer);
      },
    };
  },
});
</script>
<style lang="scss" scoped>
.match {
  p {
    margin: 0 0 6px;
  }
  ul {
    margin: 0 0 10px;
    padding-left: 20px;
    font-size: 0.8125rem;
    line-height: 1.5;
    color: var(--text-muted);
    overflow-wrap: anywhere;
  }
  > .q-btn {
    min-height: 40px;
    margin: 0 6px 6px 0;
  }
}
</style>
