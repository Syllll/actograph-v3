import type { AdjustOptions, AdjustTargets, GraphTool, GraphToolHost, ToolPointer } from '../interaction/types';

/**
 * Outil Ajuster : poignées, prise en main, glisser avec aperçu, menus.
 * Émet `adjustTap`, `adjustDrop` et `adjustDensity` ; n'écrit rien lui-même.
 *
 * Les gestes sont développés en dernier (lot G du plan) : tant que ce n'est
 * pas fait, l'outil ne prend aucun geste et se comporte comme Consulter.
 */
export class AdjustTool implements GraphTool {
  readonly id = 'adjust' as const;

  constructor(protected readonly host: GraphToolHost) {}

  public setTargets(_targets: AdjustTargets | null): void {}
  public setOptions(_options: AdjustOptions): void {}
  /** Retire l'aperçu d'un glisser relâché (écriture terminée ou refusée). */
  public clearPreview(): void {}
  public activate(): void {}
  public deactivate(): void {}
  public handlesTaps(): boolean {
    return false;
  }
  public onPointerDown(_pointer: ToolPointer): boolean {
    return false;
  }
  public onPointerMove(_pointer: ToolPointer): void {}
  public onPointerUp(_pointer: ToolPointer): void {}
  public onPointerCancel(): void {}
  public onHover(_pointer: ToolPointer | null): void {}
  public sync(): void {}
  public syncPositions(): void {}
  public destroy(): void {}
}
