import fs from 'node:fs';
import path from 'node:path';

import { CATEGORIES, LIMITS, PriceTier, Tag, type Category } from '@/contracts';

/**
 * The knowledge base in kb/*.md, read once per process. Four files go into every prompt;
 * category-defaults.md is also parsed into the offline fallback for ✨ Suggest.
 */

export type CategoryDefault = { name: string; priceTier: number; tags: string[] };

export type Knowledge = {
  playbook: string;
  tone: string;
  dietary: string;
  defaultsText: string;
  defaults: Record<Category, CategoryDefault[]>;
};

export class KnowledgeError extends Error {
  override name = 'KnowledgeError';
}

const FILES = {
  playbook: 'fairness-playbook.md',
  tone: 'tone-guide.md',
  dietary: 'dietary-conflicts.md',
  defaults: 'category-defaults.md',
} as const;

let cached: { dir: string; knowledge: Knowledge } | null = null;

/** Reads kb/ next to package.json. Throws a KnowledgeError if a file is missing or malformed. */
export function loadKnowledge(
  dir = path.join(/* turbopackIgnore: true */ process.cwd(), 'kb'),
): Knowledge {
  if (cached?.dir === dir) return cached.knowledge;
  const read = (file: string) => {
    try {
      return fs.readFileSync(path.join(dir, file), 'utf8');
    } catch (error) {
      throw new KnowledgeError(`Can't read kb/${file}: ${(error as Error).message}`);
    }
  };
  const defaultsText = read(FILES.defaults);
  const knowledge: Knowledge = {
    playbook: read(FILES.playbook),
    tone: read(FILES.tone),
    dietary: read(FILES.dietary),
    defaultsText,
    defaults: parseCategoryDefaults(defaultsText),
  };
  cached = { dir, knowledge };
  return knowledge;
}

/** `## food` sections of `- Name | tier | tag, tag` lines. */
export function parseCategoryDefaults(markdown: string): Record<Category, CategoryDefault[]> {
  const result: Record<Category, CategoryDefault[]> = {
    food: [],
    activity: [],
    trip: [],
    custom: [],
  };
  let section: Category | null = null;
  for (const line of markdown.split('\n')) {
    const heading = /^##\s+(\S+)\s*$/.exec(line);
    if (heading) {
      const name = heading[1] as string;
      section = (CATEGORIES as readonly string[]).includes(name) ? (name as Category) : null;
      continue;
    }
    const item = /^-\s+(.+?)\s*\|\s*(\d)\s*\|\s*(.*)$/.exec(line);
    if (!item || !section) continue;
    const [, name, tier, tagList] = item as unknown as [string, string, string, string];
    const priceTier = PriceTier.safeParse(Number(tier));
    if (!priceTier.success || name.length > LIMITS.optionName) {
      throw new KnowledgeError(`category-defaults.md: bad line "${line}"`);
    }
    const tags = tagList
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean)
      .map((tag) => {
        const parsed = Tag.safeParse(tag);
        if (!parsed.success) throw new KnowledgeError(`category-defaults.md: bad tag "${tag}"`);
        return parsed.data;
      });
    result[section].push({ name, priceTier: priceTier.data, tags });
  }
  return result;
}

/** The dietary table in dietary-conflicts.md as `{ need: { blocks, unlessTag } }`. */
export function parseDietaryTable(markdown: string) {
  const table: Record<string, { blocks: string[]; unlessTag: string }> = {};
  for (const line of markdown.split('\n')) {
    const cells = line.split('|').map((cell) => cell.trim());
    if (cells.length < 5 || !cells[1] || cells[1] === 'Need' || /^-+$/.test(cells[1])) continue;
    table[cells[1]] = {
      blocks: (cells[2] ?? '').split(',').map((tag) => tag.trim()),
      unlessTag: cells[3] ?? '',
    };
  }
  return table;
}
