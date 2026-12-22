export interface SvgDocument {
    markup: string;
    width: number;
    height: number;
}
export declare function escapeXml(value: string): string;
export declare function svgNumber(value: number): string;
export declare function createSvgDocument(width: number, height: number, body: string): SvgDocument;
/** Keep original drawing coordinates when embedding a Pixi SVG with a nonzero viewBox. */
export declare function svgBody(markup: string, prefix: string): string;
export declare function combineSvgDocuments(graph: SvgDocument, legend: SvgDocument): SvgDocument;
//# sourceMappingURL=svg-document.d.ts.map