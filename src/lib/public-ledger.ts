import type { Transaction } from '@prisma/client';

// Bank descriptions include the counterparty and the unfiltered statement memo.
// Only the treasurer needs these values and the deduplication key.
export function transactionsForViewer<T extends Transaction>(rows: T[], admin: boolean) {
  if (admin) return rows;
  return rows.map(({ uniqueHash, ...row }) => {
    if (row.sourceType === 'MANUAL' && !uniqueHash?.startsWith('KB-')) return row;
    return {
      ...row,
      description: row.type === 'INCOME' ? '통장 입금' : '통장 출금',
      receiptUrl: null,
    };
  });
}
