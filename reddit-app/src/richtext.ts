// The feed's markdown as Reddit rich text, the format that takes images inside a post.
import { RichTextBuilder } from "@devvit/shared-types/richtext/RichTextBuilder.js";
import { makeFormatting } from "@devvit/shared-types/richtext/elements.js";
import type { ListItemContext, ParagraphContext } from "@devvit/shared-types/richtext/contexts.js";
import { lexer, type Token, type Tokens } from "marked";
import type { Article } from "./news.ts";

type Style = { bold?: boolean; italic?: boolean };

const plain = (tokens: Token[]): string =>
  tokens.map((t) => ("tokens" in t && t.tokens ? plain(t.tokens) : t.type === "br" ? " " : "text" in t ? t.text : t.raw)).join("");

function inline(p: ParagraphContext, tokens: Token[], style: Style = {}): void {
  const formatted = (text: string) => ({
    text,
    ...(style.bold || style.italic ? { formatting: [makeFormatting({ ...style, startIndex: 0, length: text.length })] } : {}),
  });
  for (const t of tokens) {
    if (t.type === "br") p.linebreak();
    else if (t.type === "strong") inline(p, t.tokens ?? [], { ...style, bold: true });
    else if (t.type === "em") inline(p, t.tokens ?? [], { ...style, italic: true });
    else if (t.type === "link") p.link({ ...formatted(plain(t.tokens ?? [])), url: t.href });
    else if ("tokens" in t && t.tokens) inline(p, t.tokens, style);
    else {
      const text = t.type === "text" || t.type === "escape" ? t.text : t.raw;
      if (text) p.text(formatted(text));
    }
  }
}

function block(to: RichTextBuilder | ListItemContext, t: Token): void {
  if (t.type === "space") return;
  if (t.type === "heading") {
    to.heading({ level: t.depth }, (h) => h.rawText(plain(t.tokens ?? [])));
  } else if (t.type === "list") {
    to.list({ ordered: Boolean(t.ordered) }, (list) => {
      for (const item of (t as Tokens.List).items) list.item((li) => item.tokens.forEach((child) => block(li, child)));
    });
  } else {
    to.paragraph((p) => inline(p, "tokens" in t && t.tokens ? t.tokens : [{ type: "text", raw: t.raw, text: t.raw.trim() }]));
  }
}

/** The whole post. `images` maps the site's image URLs to Reddit's; one that is
 *  missing is left out. */
export function body(article: Article, images: ReadonlyMap<string, string>): RichTextBuilder {
  const doc = new RichTextBuilder();
  doc.paragraph((p) => p.link({ text: "Official news post", url: article.url }));
  for (const b of article.blocks) {
    if ("text" in b) {
      for (const t of lexer(b.text)) block(doc, t);
      continue;
    }
    const mediaUrl = images.get(b.image);
    if (mediaUrl) doc.image({ mediaUrl });
  }
  return doc;
}
