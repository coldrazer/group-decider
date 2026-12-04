/**
 * The tags a host can put on an option from the forms. They are exactly the tags the
 * default dietary map (src/domain/dietary.ts) understands: "what it is" gets ruled out
 * for that need, and "it caters" is the unless-tag that keeps it in.
 */

export const OPTION_TAG_GROUPS = [
  {
    id: 'kind',
    legend: 'What it is',
    tags: ['steakhouse', 'bbq', 'seafood', 'pizza', 'bakery', 'dairy-heavy'],
  },
  {
    id: 'caters',
    legend: 'It caters for',
    tags: ['veg-options', 'vegan-options', 'gf-options', 'halal'],
  },
] as const;

export const OPTION_TAGS = OPTION_TAG_GROUPS.flatMap((group) => group.tags);
export type OptionTag = (typeof OPTION_TAGS)[number];

const LABELS: Record<OptionTag, string> = {
  steakhouse: 'Steakhouse',
  bbq: 'BBQ',
  seafood: 'Seafood',
  pizza: 'Pizza',
  bakery: 'Bakery',
  'dairy-heavy': 'Dairy-heavy',
  'veg-options': 'Vegetarian options',
  'vegan-options': 'Vegan options',
  'gf-options': 'Gluten-free options',
  halal: 'Halal',
};

/** "steakhouse" → "Steakhouse". Tags outside the picker keep their stored spelling. */
export function tagLabel(tag: string): string {
  return Object.hasOwn(LABELS, tag) ? LABELS[tag as OptionTag] : tag.replaceAll('_', ' ');
}
