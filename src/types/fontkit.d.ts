// fontkit ships no types. Only what lib/pdf/fonts.ts uses to check the
// Arabic PDF font before registering it.
declare module "fontkit" {
  export type Font = {
    postscriptName: string;
    numGlyphs: number;
    hasGlyphForCodePoint(codePoint: number): boolean;
  };
  export type FontCollection = { fonts: Font[] };
  export function create(buffer: Buffer | Uint8Array, postscriptName?: string): Font | FontCollection;
}
