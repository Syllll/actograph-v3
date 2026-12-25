<template>
  <q-page
    class="col column no-wrap bg-primary-lowest text-text"
    :style-fn="$slots.header && !compactWorkspace ? windowHeight : undefined"
  >
    <slot name="header"></slot>
    <div class="page-scroll" :class="computedState.myClass" style="overflow: auto">
      <div class="col page-body" style="display: flex; flex-wrap: wrap">
        <div class="page-content" style="flex: 1 0 100%">
          <slot> </slot>
        </div>
      </div>
    </div>
  </q-page>
</template>

<script lang="ts">
import { defineComponent, reactive, computed } from 'vue';
import { compactWorkspace } from 'src/composables/use-drawer';

export default defineComponent({
  props: {
    padding: { type: Boolean, default: false },
  },
  setup(props) {
    const computedState = reactive({
      myClass: computed(
        () => `col fit column ${props.padding ? 'q-pa-md ' : ''}`
      ),
    });

    // Avec un bandeau, la page tient dans la fenêtre et défile sous lui. En
    // écran compact, _compact-workspace.scss fixe déjà cette hauteur.
    const windowHeight = (offset: number, height: number) => ({ height: `${height - offset}px` });

    return { computedState, props, compactWorkspace, windowHeight };
  },
});
</script>
