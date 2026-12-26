import { describe, expect, it } from 'vitest';
import { eaten, newDish, setEnergy } from '../model';
import { PIECE_MAX, PLATE_FOODS, PLATE_FULL, canPut, changePlate, type Piece } from '../plate';

describe('the plate', () => {
  it('goes back to where it was when a serving is put on and taken off', () => {
    const dish = newDish('manual');
    let pieces: Piece[] = changePlate(dish, [], 'rice', 1);
    const before = eaten(dish, 'intake_calories');
    pieces = changePlate(dish, pieces, 'egg', 1);
    pieces = changePlate(dish, pieces, 'egg', 1);
    expect(pieces).toEqual([{ id: 'rice', count: 1 }, { id: 'egg', count: 2 }]);
    pieces = changePlate(dish, changePlate(dish, pieces, 'egg', -1), 'egg', -1);
    expect(pieces).toEqual([{ id: 'rice', count: 1 }]);
    expect(eaten(dish, 'intake_calories')).toBe(before);
  });

  it('adds to energy the user typed instead of overwriting it', () => {
    const dish = newDish('manual');
    const pieces = changePlate(dish, [], 'rice', 1);
    setEnergy(dish, 300);
    changePlate(dish, pieces, 'milk', 1);
    expect(eaten(dish, 'intake_calories')).toBeCloseTo(453, 0);
  });

  it('stops at a full plate but still takes more of what is on it', () => {
    const full = PLATE_FOODS.slice(0, PLATE_FULL).map(({ id }) => ({ id, count: 1 }));
    expect(canPut(full, PLATE_FOODS[PLATE_FULL]!.id)).toBe(false);
    expect(canPut(full, full[0]!.id)).toBe(true);
    expect(canPut([{ id: 'rice', count: PIECE_MAX }], 'rice')).toBe(false);
  });
});
