import { nextTick, onBeforeUnmount, ref, watch, type Ref } from 'vue';

/** A section over the whole window of the application: nothing is saved. What it
 * covers cannot be reached meanwhile. */
export function useLarge(root: Ref<HTMLElement | undefined>, button: () => HTMLElement | undefined) {
  const large = ref(false);
  let covered: HTMLElement[] = [];
  function cover(on: boolean) {
    for (const el of covered) el.inert = false;
    covered = [];
    // The menus and windows of Quasar are beside the application, in the body.
    let el = on ? root.value : undefined;
    while (el?.parentElement && el.parentElement !== document.body) {
      for (const other of el.parentElement.children)
        if (other !== el && other instanceof HTMLElement && !other.inert) {
          other.inert = true;
          covered.push(other);
        }
      el = el.parentElement;
    }
  }
  function onKey(e: KeyboardEvent) {
    // Escape first closes the menu or the window opened over the graphs.
    if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('.q-menu, .q-dialog')) return;
    void setLarge(false);
  }
  async function setLarge(on: boolean) {
    large.value = on;
    await nextTick();
    button()?.focus();
  }
  watch(
    large,
    (on) => {
      cover(on);
      window[on ? 'addEventListener' : 'removeEventListener']('keydown', onKey as EventListener);
    },
    { flush: 'post' }
  );
  onBeforeUnmount(() => {
    cover(false);
    window.removeEventListener('keydown', onKey);
  });
  return { large, setLarge };
}
