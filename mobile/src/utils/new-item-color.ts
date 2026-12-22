import { getNewItemColor } from '@actograph/core';
import type { IProtocolItemWithChildren } from '@database/repositories/protocol.repository';

type ColoredItem = Pick<IProtocolItemWithChildren, 'type' | 'color' | 'meta'> & { children?: ColoredItem[] };

const toCoreItem = (item: ColoredItem): NonNullable<Parameters<typeof getNewItemColor>[0]>[number] => ({
  type: item.type,
  meta: item.meta,
  graphPreferences: { color: item.color },
  children: item.children?.map(toCoreItem),
});

/** Couleur d'un nouvel élément : la première de la palette que le protocole n'utilise pas encore. */
export function newItemColor(items: readonly ColoredItem[]): string | undefined {
  return getNewItemColor(items.map(toCoreItem)) ?? undefined;
}
