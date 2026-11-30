import { graphemeWidth } from "../../cli/src/style.ts";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const SEQUENCE = /\x1b(?:\[[0-?]*[ -\/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[PX^_][^\x1b]*\x1b\\|[ -\/]*[0-~])?/g;
const UNSAFE = /[\x00-\x08\x0a-\x1f\x7f-\x9f؜‎‏‪-‮⁦-⁩]/g;
const WIDE_PICTOGRAPH = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;

export function sanitizeText(text: string): string {
  return text.replace(/\t/g, "  ").replace(SEQUENCE, "").replace(UNSAFE, "");
}

export function sanitizeBlock(text: string): string {
  return text.replace(/\r\n?/g, "\n").split("\n").map(sanitizeText).join("\n");
}

export function segmentWidth(segment: string): number {
  if (WIDE_PICTOGRAPH.test(segment) && !segment.includes("︎")) return 2;
  return graphemeWidth(segment);
}

export function cellWidth(text: string): number {
  if (/^[\x20-\x7e]*$/.test(text)) return text.length;
  let width = 0;
  for (const { segment } of graphemes.segment(text)) width += segmentWidth(segment);
  return width;
}

export function clipCells(text: string, width: number): string {
  if (cellWidth(text) <= width) return text;
  let out = "";
  let used = 0;
  for (const { segment } of graphemes.segment(text)) {
    const size = segmentWidth(segment);
    if (used + size > width - 1) break;
    out += segment;
    used += size;
  }
  return `${out}…`;
}

export function padCells(text: string, width: number): string {
  const used = cellWidth(text);
  return used >= width ? clipCells(text, width) : text + " ".repeat(width - used);
}

export function graphemeList(text: string): string[] {
  return [...graphemes.segment(text)].map((part) => part.segment);
}

export function writeErr(text: string): void {
  process.stderr.write(`${sanitizeBlock(text)}\n`);
}

export function writeOut(text: string): void {
  process.stdout.write(`${sanitizeBlock(text)}\n`);
}
