/** The most subtitle text kept, in characters: about an hour of speech. */
export const MAX_SUBTITLES = 30_000;

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&nbsp;": " ",
};

/**
 * WebVTT subtitles as plain text, one caption line per line: no header, cue ids, timings,
 * styling or tags. Automatic captions repeat each line in the next cue as they roll, so a line
 * equal to one of the last two kept is dropped.
 */
export function vttToText(vtt: string): string {
  const lines: string[] = [];
  const blocks = vtt.replace(/\r\n?/g, "\n").split(/\n{2,}/);
  for (const block of blocks) {
    const rows = block.split("\n");
    const timing = rows.findIndex((row) => row.includes("-->"));
    // The header, NOTE, STYLE and REGION blocks have no timing line.
    if (timing === -1) continue;
    for (const row of rows.slice(timing + 1)) {
      const text = row
        .replace(/<[^>]*>/g, "")
        .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (entity) => ENTITIES[entity] ?? entity)
        .replace(/\s+/g, " ")
        .trim();
      if (text === "" || lines.slice(-2).includes(text)) continue;
      lines.push(text);
    }
  }
  return lines.join("\n").slice(0, MAX_SUBTITLES);
}
