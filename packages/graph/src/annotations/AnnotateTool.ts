import type { AnnotationToolKind, GraphTool, GraphToolHost, ToolPointer } from '../interaction/types';
import type { AnnotationOverlay } from './AnnotationOverlay';

/**
 * Outil Annoter : poser une bulle ou une zone, ouvrir une annotation, déplacer
 * la bulle, la pointe ou les bords d'une zone. Émet `annotationTap`,
 * `annotationCreate` et `annotationChange` ; n'écrit rien lui-même.
 */
export class AnnotateTool implements GraphTool {
  readonly id = 'annotate' as const;

  constructor(
    protected readonly host: GraphToolHost,
    protected readonly overlay: AnnotationOverlay,
  ) {}

  public setKind(_kind: AnnotationToolKind): void {}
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
