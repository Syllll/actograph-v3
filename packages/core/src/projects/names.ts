/** Parts of a chronicle name: "Desk, Before, Monday" or "Desk - Before". */
export const nameParts = (name: string) =>
  // A date such as 12/03 stays whole.
  name
    .trim()
    .split(/\s*[,;]\s*|\s*\/(?!\d)\s*|\s+[-–—]\s+/)
    .filter(Boolean);
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Short names for the screen: without what all the chronicles share, nor what the
 * title of the group already says. */
export function shortProjectNames(names: string[]) {
  const all = names.map(nameParts);
  let skip = 0;
  // With two or three chronicles, keep enough words to recognise them.
  while (
    names.length > 1 &&
    (names.length > 3 || !skip) &&
    all.every((x) => x.length > skip + 1 && x[skip] === all[0][skip])
  )
    skip++;
  return (name: string, group = '') => {
    const parts = nameParts(name);
    const own = names.length > 1 && parts.length > skip ? parts.slice(skip) : parts;
    const title = group.toLowerCase();
    const rest = own.filter((v) => {
      const part = v.toLowerCase();
      return title !== part && !title.startsWith(part + ' ');
    });
    return upper((rest.length ? rest : own).join(', ')) || name;
  };
}
