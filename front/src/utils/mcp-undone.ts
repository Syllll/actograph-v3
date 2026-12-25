import type { McpUndoResult } from '@services/mcp/index.service';

/** Clé du message après une annulation : dit aussi ce que l'utilisateur y a perdu. */
export const undoneMessage = (results: McpUndoResult[]) => {
  const manual = results.some((result) => result.overwroteManualWork);
  const display = results.some((result) => result.displayChangesReverted);
  if (manual) return display ? 'undoneManualDisplay' : 'undoneManual';
  return display ? 'undoneDisplay' : 'undone';
};
