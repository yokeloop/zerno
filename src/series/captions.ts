// A frame's caption: one English line without emoji (README.md, Rules).

export function captionProblems(text: string): string[] {
  const out: string[] = [];
  if (!text.trim()) out.push("empty");
  if (/[\r\n]/.test(text.trim())) out.push("more than one line");
  if (/\p{Extended_Pictographic}/u.test(text)) out.push("emoji");
  if (/\p{Script=Cyrillic}/u.test(text)) out.push("not English: Cyrillic letters");
  return out;
}

/** The text of a post's caption.txt: `<position>. <caption>`, one line per frame. */
export function postCaption(captions: string[]): string {
  return captions.map((c, i) => `${i + 1}. ${c}`).join("\n");
}
