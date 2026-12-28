/**
 * Un appui sur le graphe ferme d'abord le menu ouvert, comme partout ailleurs.
 *
 * Quasar ferme ses menus sur `mousedown`. Le canevas et la réglette annulent
 * `pointerdown`, donc le navigateur n'envoie jamais ce `mousedown` et le menu
 * reste ouvert. On l'envoie ici : Quasar décide seul de ce qu'il ferme et le
 * note sur l'événement (`qClickOutside`).
 *
 * Sur un canevas, à poser en phase de capture. Si un menu s'est fermé, l'appui
 * s'arrête là (rend vrai) : il ne déplace rien et n'ajoute rien au graphe.
 */
export function closeMenusOnPress(event: PointerEvent): boolean {
  const outside = new MouseEvent('mousedown', { bubbles: true, cancelable: true }) as MouseEvent & {
    qClickOutside?: boolean;
  };
  event.target?.dispatchEvent(outside);
  if (!outside.qClickOutside) return false;
  event.stopPropagation();
  return true;
}
