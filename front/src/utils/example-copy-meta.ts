/**
 * Fuseau d'une chronique d'exemple copiée.
 *
 * Un exemple sans fuseau prend celui du poste, comme avant. Un exemple qui
 * déclare déjà son fuseau le garde : ses relevés en dates seules sont
 * enregistrés à midi dans ce fuseau, et le remplacer décalerait le jour
 * affiché pour un utilisateur éloigné de ce fuseau.
 *
 * Renvoie `null` quand la `meta` n'a pas à être réécrite.
 */
export function exampleCopyMeta(
  meta: Record<string, unknown> | null | undefined,
  localTimeZone: string,
): Record<string, unknown> | null {
  const timeZone = meta?.timeZone;
  if (typeof timeZone === 'string' && timeZone.trim() !== '') return null;
  return { ...(meta ?? {}), timeZone: localTimeZone };
}
