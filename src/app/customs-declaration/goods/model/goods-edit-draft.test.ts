import {describe, expect, it} from 'vitest';

import {GoodsItem} from '@/modules/customs-declaration';

import {
  EMPTY_DRAFTS,
  changedItems,
  draftValue,
  hasInvalidDraft,
  removeSavedDrafts,
  sendableInputs,
  setDraftField,
} from './goods-edit-draft';

const first = new GoodsItem({
  id: 'g1',
  position: 1,
  itemCode: 'AT-001',
  hsCode: '61091000',
  description: 'Áo thun',
});

const second = new GoodsItem({
  id: 'g2',
  position: 2,
  itemCode: null,
  hsCode: null,
  description: null,
});

const items = [first, second];

describe('goods edit draft', () => {
  it('shows the typed text over the saved value', () => {
    const drafts = setDraftField(EMPTY_DRAFTS, first, 'itemCode', 'AT-002');

    expect(draftValue(drafts, first, 'itemCode')).toBe('AT-002');
    expect(draftValue(drafts, first, 'hsCode')).toBe('61091000');
  });

  it('stops counting a row as changed once the saved value is typed back', () => {
    const edited = setDraftField(EMPTY_DRAFTS, first, 'itemCode', 'AT-002');
    const restored = setDraftField(edited, first, 'itemCode', 'AT-001');

    expect(changedItems(restored, items)).toEqual([]);
    expect(setDraftField(EMPTY_DRAFTS, second, 'itemCode', '  ').size).toBe(0);
  });

  it('sends whole normalized rows for changed items only', () => {
    const drafts = setDraftField(
      setDraftField(EMPTY_DRAFTS, first, 'description', '  Áo mới '),
      second,
      'hsCode',
      '610910',
    );

    expect(sendableInputs(drafts, items)).toEqual([
      {id: 'g1', itemCode: 'AT-001', hsCode: '61091000', description: 'Áo mới'},
      {id: 'g2', itemCode: null, hsCode: '610910', description: null},
    ]);
  });

  it('flags a non-numeric HS code', () => {
    expect(
      hasInvalidDraft(
        setDraftField(EMPTY_DRAFTS, first, 'hsCode', 'abc'),
        items,
      ),
    ).toBe(true);

    expect(
      hasInvalidDraft(
        setDraftField(EMPTY_DRAFTS, first, 'hsCode', '61091099'),
        items,
      ),
    ).toBe(false);
  });

  it('auto-saves valid rows and holds back a row with an invalid HS code', () => {
    const drafts = setDraftField(
      setDraftField(EMPTY_DRAFTS, first, 'description', 'Mới'),
      second,
      'hsCode',
      'abc',
    );

    expect(sendableInputs(drafts, items).map(input => input.id)).toEqual([
      'g1',
    ]);
  });

  it('keeps text typed while a save was in flight and drops what the saved rows now hold', () => {
    const savedInputsById = new Map([
      [
        'g1',
        {id: 'g1', itemCode: 'AT-001', hsCode: '61091000', description: 'Mới'},
      ],
    ]);

    const typedLater = setDraftField(
      setDraftField(EMPTY_DRAFTS, first, 'description', 'Mới hơn'),
      first,
      'itemCode',
      'AT-9',
    );

    expect(removeSavedDrafts(typedLater, savedInputsById).get('g1')).toEqual({
      description: 'Mới hơn',
      itemCode: 'AT-9',
    });

    expect(
      removeSavedDrafts(
        setDraftField(EMPTY_DRAFTS, first, 'description', 'Mới'),
        savedInputsById,
      ).size,
    ).toBe(0);
  });
});
