import {useEffect, useRef, useState} from 'react';

import type {
  GoodsImportResponse,
  ImportGoodsFromCatalogUseCase,
} from '@/modules/customs-declaration';

interface GoodsImportState {
  importing: boolean;
  /** Rejects when the import fails, or with an `AbortError` when it was cancelled. */
  submit: (catalogItemIds: string[]) => Promise<GoodsImportResponse>;
}

/** Submits a catalogue import and tells whether one is running. */
export function useGoodsImport(
  importGoodsUseCase: Pick<ImportGoodsFromCatalogUseCase, 'execute'>,
  shipmentId: string,
): GoodsImportState {
  const [importing, setImporting] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  // Cancel an import when the dialog unmounts.
  useEffect(() => () => abortRef.current?.abort(), []);

  const submit = async (
    catalogItemIds: string[],
  ): Promise<GoodsImportResponse> => {
    const controller = new AbortController();

    abortRef.current = controller;
    setImporting(true);

    try {
      return await importGoodsUseCase.execute(
        shipmentId,
        {catalogItemIds},
        controller.signal,
      );
    } finally {
      setImporting(false);
    }
  };

  return {importing, submit};
}
