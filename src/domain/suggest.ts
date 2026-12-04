/**
 * Pure helpers for checking AI suggestions against what the group has already said.
 * The model's tags are a claim, not a fact, so names are also read for the words that
 * trigger the dietary map (a "Steak night" is a steakhouse whatever the model tagged it).
 */

/** Tag → words in a name that imply it. Only tags the default dietary map (dietary.ts) blocks. */
const NAME_HINTS: Readonly<Record<string, RegExp>> = {
  steakhouse: /\b(steak|steaks|steakhouse|chophouse)\b/,
  bbq: /\b(bbq|barbecue|barbeque|smokehouse|brisket|ribs)\b/,
  seafood: /\b(seafood|sushi|sashimi|oyster|oysters|fish|lobster|crab|shrimp|poke|ceviche)\b/,
  pizza: /\b(pizza|pizzas|pizzeria)\b/,
  bakery: /\b(bakery|bagel|bagels|pastry|pastries|patisserie|donut|donuts|doughnut|doughnuts)\b/,
  'dairy-heavy': /\b(fondue|cheese|creamery|gelato|ice cream)\b/,
};

/** Tags the option's name implies, in map order. A host cannot turn these off. */
export function inferredTags(name: string): string[] {
  const lower = name.toLowerCase();
  return Object.entries(NAME_HINTS)
    .filter(([, pattern]) => pattern.test(lower))
    .map(([tag]) => tag);
}

/** `tags` plus every tag the option's name implies, without repeats. */
export function withInferredTags(name: string, tags: readonly string[]): string[] {
  return [...new Set([...tags, ...inferredTags(name)])];
}
