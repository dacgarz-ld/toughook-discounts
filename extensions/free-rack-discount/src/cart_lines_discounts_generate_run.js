import { CONFIG, findFreeRackLine } from './free_rack';

/**
 * @typedef {import("../generated/api").CartInput} RunInput
 * @typedef {import("../generated/api").CartLinesDiscountsGenerateRunResult} CartLinesDiscountsGenerateRunResult
 */

/**
 * @param {RunInput} input
 * @returns {CartLinesDiscountsGenerateRunResult}
 */
export function cartLinesDiscountsGenerateRun(input) {
  if (!input.discount.discountClasses.includes('PRODUCT')) return { operations: [] };

  const rackLine = findFreeRackLine(input.cart);
  if (!rackLine) return { operations: [] };

  return {
    operations: [
      {
        productDiscountsAdd: {
          candidates: [
            {
              message: CONFIG.message,
              targets: [{ cartLine: { id: rackLine.id, quantity: 1 } }],
              value: { percentage: { value: 100 } },
            },
          ],
          selectionStrategy: 'FIRST',
        },
      },
    ],
  };
}
