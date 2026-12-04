import { describe, expect, it } from 'vitest';

import { DEFAULT_DIETARY_CONFLICTS } from '@/domain/dietary';

import { OPTION_TAGS, tagLabel } from './option-tags';

describe('option tags', () => {
  it('offers exactly the tags the default dietary map uses', () => {
    const fromMap = new Set<string>();
    for (const conflict of Object.values(DEFAULT_DIETARY_CONFLICTS)) {
      for (const tag of conflict.blocks) fromMap.add(tag);
      if (conflict.unlessTag) fromMap.add(conflict.unlessTag);
    }
    expect(new Set(OPTION_TAGS)).toEqual(fromMap);
  });

  it('names them for people', () => {
    expect(tagLabel('steakhouse')).toBe('Steakhouse');
    expect(tagLabel('veg-options')).toBe('Vegetarian options');
    expect(tagLabel('outdoor_seating')).toBe('outdoor seating');
  });
});
