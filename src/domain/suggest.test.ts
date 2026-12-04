import { describe, expect, it } from 'vitest';

import { DEFAULT_DIETARY_CONFLICTS } from './dietary';
import { passesLimits } from './engine';
import { withInferredTags } from './suggest';

describe('withInferredTags', () => {
  it.each([
    ['Steak night', 'steakhouse'],
    ['Texas Smokehouse', 'bbq'],
    ['Sushi bar', 'seafood'],
    ['Pizzeria Roma', 'pizza'],
    ['Bagel brunch', 'bakery'],
    ['Fondue evening', 'dairy-heavy'],
  ])('reads %s as %s', (name, tag) => {
    expect(withInferredTags(name, [])).toEqual([tag]);
  });

  it("keeps the model's own tags and never repeats one", () => {
    expect(withInferredTags('Sushi bar', ['japanese', 'seafood'])).toEqual(['japanese', 'seafood']);
  });

  it('adds nothing for a name that implies nothing', () => {
    expect(withInferredTags('Board game café', ['indoor'])).toEqual(['indoor']);
  });

  it("makes a mis-tagged suggestion fail the filter the model's tags would have passed", () => {
    const mistagged = { priceTier: 3, tags: withInferredTags('Steak night', ['dinner']) };
    const voters = [{ maxPrice: null, dietary: ['vegetarian'] }];
    expect(passesLimits([mistagged], voters, DEFAULT_DIETARY_CONFLICTS)).toEqual([]);
  });
});
