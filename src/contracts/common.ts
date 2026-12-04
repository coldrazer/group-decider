import { z } from 'zod';

/**
 * Building blocks shared by every contract. Everything in src/contracts is plain Zod
 * with no Node or database imports, so client components and server code validate
 * with the very same schemas.
 */

/** Field limits, mirrored by the database column sizes (prisma/schema.prisma). */
export const LIMITS = {
  title: 80,
  context: 200,
  optionName: 60,
  minOptions: 2,
  maxOptions: 12,
  maxVoters: 30,
  tag: 24,
  tagsPerOption: 8,
  displayName: 24,
  note: 140,
  /** AI calls per decision: ✨ Suggest taps and the one written verdict. */
  aiSuggestCalls: 5,
  aiVerdictCalls: 1,
} as const;

export const CATEGORIES = ['food', 'activity', 'trip', 'custom'] as const;
export const Category = z.enum(CATEGORIES);
export type Category = z.infer<typeof Category>;

export const DecisionStatus = z.enum(['open', 'deciding', 'decided']);
export type DecisionStatus = z.infer<typeof DecisionStatus>;

export const OptionAddedBy = z.enum(['host', 'agent', 'voter']);
export type OptionAddedBy = z.infer<typeof OptionAddedBy>;

export const ExplanationSource = z.enum(['agent', 'template']);
export type ExplanationSource = z.infer<typeof ExplanationSource>;

/**
 * Dietary needs a voter can set: exactly the needs the engine's default conflict map
 * knows (src/domain/dietary.ts, checked by a test), so every choice a voter sees really
 * knocks something out. Kept in code, not a database enum, so the list can grow without
 * a migration.
 */
export const DIETARY = ['vegetarian', 'vegan', 'gluten-free', 'halal'] as const;
export const Dietary = z.enum(DIETARY);
export type Dietary = z.infer<typeof Dietary>;
/** Narrows a stored need (plain text in the database) to one the ballot accepts. */
export const isDietary = (need: string): need is Dietary => Dietary.safeParse(need).success;

/** 1 👍, 0 😐, -1 👎 */
export const Rating = z.union([z.literal(-1), z.literal(0), z.literal(1)]);
export type Rating = z.infer<typeof Rating>;

/** 1–4, shown as $ to $$$$. */
export const PriceTier = z.int().min(1).max(4);
export type PriceTier = z.infer<typeof PriceTier>;

/** Same alphabet as src/lib/tokens.ts and the database check: 2-9, a-z without l and o. */
export const SLUG_PATTERN = /^[2-9a-km-np-z]{8}$/;
export const Slug = z.string().regex(SLUG_PATTERN, 'is not a decision link');

export const Uuid = z.uuid();

/** Dates cross the wire as ISO 8601 strings, so views are JSON-safe for client components. */
export const IsoDateTime = z.iso.datetime({ offset: true });

// Control characters (C0/C1, DEL), invisible text-direction overrides (which can make
// "gpj.exe" display as "exe.jpg") and zero-width characters: never meaningful in a name.
const INVISIBLE =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
// Something that reads as an HTML tag: "<b", "</", "<!", "<?". Plain "<3" or "< $20" is fine.
const HTML_TAG = /<\s*[/!?a-z]/i;

/** Removes control and invisible characters; single-line text also loses line breaks. */
export function cleanText(value: string, { multiline = false } = {}) {
  const visible = value.normalize('NFC').replace(INVISIBLE, '');
  return (multiline ? visible : visible.replace(/[\r\n\t]+/g, ' ')).trim();
}

/**
 * A short visible name (title, option, voter): trimmed, control characters stripped,
 * not blank, and no HTML. React escapes everything anyway; this keeps markup out of the
 * database, the receipt PNG and link previews altogether.
 */
export const requiredText = (max: number, label: string) =>
  z
    .string()
    .max(max * 4, `${label} can be at most ${max} characters`) // bound the work before cleaning
    .transform((value) => cleanText(value))
    .pipe(
      z
        .string()
        .min(1, `${label} can't be empty`)
        .max(max, `${label} can be at most ${max} characters`)
        .refine((value) => !HTML_TAG.test(value), `${label} can't contain HTML`),
    );

/** Optional free text (context, a note): cleaned like a name, line breaks kept; blank → null. */
export const optionalText = (max: number, label: string) =>
  z
    .string()
    .max(max * 4, `${label} can be at most ${max} characters`)
    .transform((value) => cleanText(value, { multiline: true }))
    .pipe(z.string().max(max, `${label} can be at most ${max} characters`))
    .nullish()
    .transform((value) => value || null);

/**
 * Lowercase word-ish tag: "pizza", "veg-options", "outdoor_seating". The engine matches
 * tags against the dietary map (src/domain/dietary.ts), which uses hyphens.
 */
export const Tag = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/, 'Tags use letters and digits, joined by - or _')
  .max(LIMITS.tag);

export const uniqueList = <T>(values: T[]) => [...new Set(values)];

/** How option names are compared for duplicates: "Taco Loco" = " taco  loco". */
export const nameKey = (name: string) =>
  name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
