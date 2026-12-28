/**
 * Annotations et synthèse à coller dans un autre logiciel : en texte, et mises
 * en forme pour un traitement de texte.
 */
export interface CopiedAnnotations {
  title: string;
  summary: string;
  groups: Array<{
    /** `null` : liste d'un seul tenant. */
    name: string | null;
    items: Array<{ time: string; row: string; text: string; hidden: boolean }>;
  }>;
  /** Mention d'une annotation absente du graphe. */
  hiddenLabel: string;
}

const escapeHtml = (text: string): string => text
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r?\n/g, '<br>');

const details = (item: { row: string; hidden: boolean }, hiddenLabel: string): string =>
  [item.row, item.hidden && hiddenLabel].filter(Boolean).join(', ');

const paragraph = (text: string): string => `<p>${escapeHtml(text)}</p>`;

export function annotationsToText({ title, summary, groups, hiddenLabel }: CopiedAnnotations): string {
  const lists = groups.map(({ name, items }) => [
    ...(name === null ? [] : [name]),
    ...items.map((item) => {
      const more = details(item, hiddenLabel);
      return `${item.time}\t${item.text}${more ? ` (${more})` : ''}`;
    }),
  ].join('\n'));
  return [title, summary, ...lists].filter(Boolean).join('\n\n');
}

export function annotationsToHtml({ title, summary, groups, hiddenLabel }: CopiedAnnotations): string {
  const lists = groups.map(({ name, items }) => [
    name === null ? '' : `<h3>${escapeHtml(name)}</h3>`,
    '<ul>',
    ...items.map((item) => {
      const more = details(item, hiddenLabel);
      return `<li><b>${escapeHtml(item.time)}</b> ${escapeHtml(item.text)}${more ? ` <i>(${escapeHtml(more)})</i>` : ''}</li>`;
    }),
    '</ul>',
  ].join(''));
  return [`<h2>${escapeHtml(title)}</h2>`, summary ? paragraph(summary) : '', ...lists].join('');
}

/** Met les deux versions dans le presse-papiers ; le texte seul si le système ne prend pas l'autre. */
export async function copyAnnotations(content: CopiedAnnotations): Promise<void> {
  const text = annotationsToText(content);
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([text], { type: 'text/plain' }),
        'text/html': new Blob([annotationsToHtml(content)], { type: 'text/html' }),
      })]);
      return;
    } catch (error) {
      console.warn('Rich copy refused, falling back to plain text:', error);
    }
  }
  await navigator.clipboard.writeText(text);
}
