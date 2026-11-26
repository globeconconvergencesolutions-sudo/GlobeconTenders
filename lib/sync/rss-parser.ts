export type RssItem = {
  title: string;
  link: string;
  description?: string;
  pubDate?: string;
  guid?: string;
  /** Structured closing date when the feed provides one (UNDP and others). */
  deadline?: string;
  /** Country tag when the feed provides one. */
  country?: string;
};

const DEADLINE_TAGS = [
  "undpprocnot:deadline",
  "deadline",
  "closing_date",
  "closingDate",
  "closingdate",
];
const COUNTRY_TAGS = ["undpprocnot:duty_station_cty", "country"];

function firstTag(block: string, tags: string[]): string | undefined {
  for (const tag of tags) {
    const value = readTag(block, tag);
    if (value && stripTags(value)) return stripTags(value);
  }
  return undefined;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function readTag(block: string, tag: string): string | undefined {
  const cdata = block.match(
    new RegExp(`<${tag}[^>]*><!\\[CDATA\\[([\\s\\S]*?)\\]\\]><\\/${tag}>`, "i"),
  );
  if (cdata?.[1]) return cdata[1].trim();

  const plain = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return plain?.[1]?.trim();
}

export function parseRssFeed(xml: string): RssItem[] {
  const items: RssItem[] = [];
  // Require a delimiter after `item` so the RSS 1.0 `<items>` wrapper is skipped.
  const itemBlocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? [];

  for (const block of itemBlocks) {
    const aboutMatch = block.match(/<item[^>]+rdf:about="([^"]+)"/i);
    const title = readTag(block, "title");
    const link = readTag(block, "link") ?? aboutMatch?.[1];
    if (!title || !link) continue;

    items.push({
      title: stripTags(title),
      link: stripTags(link),
      description: readTag(block, "description")
        ? stripTags(readTag(block, "description")!)
        : undefined,
      pubDate:
        readTag(block, "pubDate") ??
        readTag(block, "dc:date") ??
        readTag(block, "date"),
      guid: readTag(block, "guid") ?? aboutMatch?.[1],
      deadline: firstTag(block, DEADLINE_TAGS),
      country: firstTag(block, COUNTRY_TAGS),
    });
  }

  if (items.length > 0) return items;

  const atomEntries = xml.match(/<entry[\s\S]*?<\/entry>/gi) ?? [];
  for (const block of atomEntries) {
    const title = readTag(block, "title");
    const linkMatch = block.match(/<link[^>]+href="([^"]+)"/i);
    if (!title || !linkMatch?.[1]) continue;

    items.push({
      title: stripTags(title),
      link: linkMatch[1],
      description: readTag(block, "summary")
        ? stripTags(readTag(block, "summary")!)
        : undefined,
      pubDate: readTag(block, "updated") ?? readTag(block, "published"),
      guid: readTag(block, "id"),
    });
  }

  return items;
}
