import type {UpdateGoodsItemInput} from '../dto/customs-declaration.dto';

export type CustomsDeclarationEvent =
  | {type: 'GOODS_ITEMS_UPDATED'; items: readonly UpdateGoodsItemInput[]}
  | {type: 'GOODS_ITEMS_INVALIDATED'}
  | {type: 'CATALOG_INVALIDATED'};

export type CustomsDeclarationEventListener = (
  event: CustomsDeclarationEvent,
) => void;
