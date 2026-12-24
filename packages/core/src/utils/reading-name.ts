/** Un relevé sans nom (`null`, absent ou vide) n'a qu'une forme : `null`. */
export function normalizeReadingName(name: string | null | undefined): string | null {
  return name || null;
}
