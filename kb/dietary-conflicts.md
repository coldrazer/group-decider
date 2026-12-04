# Dietary conflicts

Mirrors `src/domain/dietary.ts` (a test keeps the two identical). A voter's need rules
out any option tagged with one of the blocked tags, unless the option also carries the
"unless" tag, which says it caters for that need.

| Need        | Blocks (tags)                         | Unless tag    |
| ----------- | ------------------------------------- | ------------- |
| vegetarian  | steakhouse, bbq, seafood              | veg-options   |
| vegan       | steakhouse, bbq, seafood, dairy-heavy | vegan-options |
| gluten-free | pizza, bakery                         | gf-options    |
| halal       | bbq                                   | halal         |

## Tagging suggestions

Tag every suggestion honestly with the tags above whenever they apply, so the filter can
protect people: a sushi place is `seafood`, a pizzeria is `pizza`, a smokehouse is `bbq`,
a fondue place is `dairy-heavy`. Add an "unless" tag (such as `veg-options`) only when
the type of place normally caters for that need. Other tags are free-form lowercase
words joined by `-`, for example `japanese` or `outdoor`.
