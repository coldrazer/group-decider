import type { DietaryConflicts } from './engine';

/**
 * The default dietary conflict map passed to decide(). A voter's need rules out options
 * tagged with any of its `blocks`, unless the option also carries `unlessTag` to say it
 * caters for that need (a steakhouse tagged "veg-options" is fine for a vegetarian).
 */
export const DEFAULT_DIETARY_CONFLICTS = {
  vegetarian: { blocks: ['steakhouse', 'bbq', 'seafood'], unlessTag: 'veg-options' },
  vegan: { blocks: ['steakhouse', 'bbq', 'seafood', 'dairy-heavy'], unlessTag: 'vegan-options' },
  'gluten-free': { blocks: ['pizza', 'bakery'], unlessTag: 'gf-options' },
  halal: { blocks: ['bbq'], unlessTag: 'halal' },
} as const satisfies DietaryConflicts;
