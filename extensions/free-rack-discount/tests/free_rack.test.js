import { describe, test, expect } from 'vitest';
import { cartLinesDiscountsGenerateRun } from '../src/cart_lines_discounts_generate_run';
import { hookTierPercent, qualifyingSpendCents } from '../src/free_rack';

const V = (id) => `gid://shopify/ProductVariant/${id}`;
const WHITE3 = V('42790350291184');
const OAK3 = V('42790359630064');
const OAK9 = V('42790359695600');
const STD_HOOK = V('46761214542064'); // $6
const MAX_HOOK = V('46761867870448'); // $8
const FRAME = V('45297931845872'); // $2.99, not a hook

const PRICES = { [WHITE3]: 45, [OAK3]: 45, [OAK9]: 99, [STD_HOOK]: 6, [MAX_HOOK]: 8, [FRAME]: 2.99 };
const HOOKS = new Set([STD_HOOK, MAX_HOOK]);

function input(items, { tagged = false, classes = ['PRODUCT'] } = {}) {
  return {
    cart: {
      buyerIdentity: tagged ? { customer: { hasAnyTag: true } } : { customer: null },
      lines: items.map(([id, quantity], i) => ({
        id: `gid://shopify/CartLine/${i + 1}`,
        quantity,
        cost: { amountPerQuantity: { amount: String(PRICES[id]) } },
        merchandise: { __typename: 'ProductVariant', id, product: { inAnyCollection: HOOKS.has(id) } },
      })),
    },
    discount: { discountClasses: classes },
  };
}

const freeLine = (result) => result.operations[0]?.productDiscountsAdd.candidates[0].targets[0].cartLine;

describe('hook tiers', () => {
  test.each([[9, 0], [10, 40], [24, 40], [25, 42], [49, 42], [50, 44], [99, 44], [100, 46], [249, 46], [250, 48], [499, 48], [500, 50], [1000, 50]])(
    '%i hooks -> %i%%', (n, pct) => expect(hookTierPercent(n)).toBe(pct),
  );
});

// Carts checked against the live store on 2026-12-08: built-in discount gave the
// rack free only in the first one.
describe('free rack', () => {
  test('9-hook rack ($99) + oak 3-hook: free', () => {
    expect(freeLine(cartLinesDiscountsGenerateRun(input([[OAK9, 1], [OAK3, 1]])))).toEqual({ id: 'gid://shopify/CartLine/2', quantity: 1 });
  });

  test('40 standard hooks ($240 -> $139.20 at 42%) + oak 3-hook: free', () => {
    expect(freeLine(cartLinesDiscountsGenerateRun(input([[STD_HOOK, 40], [OAK3, 1]])))).toBeDefined();
  });

  test('100 Max hooks ($800 -> $432 at 46%) + white 3-hook: free', () => {
    expect(freeLine(cartLinesDiscountsGenerateRun(input([[MAX_HOOK, 100], [WHITE3, 1]])))).toBeDefined();
  });

  test('9 Max + 9 standard hooks ($126 -> $75.60 at 40%): not free', () => {
    const cart = input([[MAX_HOOK, 9], [STD_HOOK, 9], [OAK3, 1]]);
    expect(qualifyingSpendCents(cart.cart.lines, 'gid://shopify/CartLine/3')).toBe(7560);
    expect(cartLinesDiscountsGenerateRun(cart).operations).toEqual([]);
  });

  test('20 Max hooks ($96 after 40%): not free; 21 ($100.80): free', () => {
    expect(cartLinesDiscountsGenerateRun(input([[MAX_HOOK, 20], [WHITE3, 1]])).operations).toEqual([]);
    expect(freeLine(cartLinesDiscountsGenerateRun(input([[MAX_HOOK, 21], [WHITE3, 1]])))).toBeDefined();
  });

  test('the free rack itself does not count toward $99, but a second one does', () => {
    // 9 Max hooks (no tier) = $72; rack x1 -> $72, rack x2 -> $117
    expect(cartLinesDiscountsGenerateRun(input([[MAX_HOOK, 9], [WHITE3, 1]])).operations).toEqual([]);
    expect(freeLine(cartLinesDiscountsGenerateRun(input([[MAX_HOOK, 9], [WHITE3, 2]])))).toEqual({ id: 'gid://shopify/CartLine/2', quantity: 1 });
  });

  test('non-hook items count at full price', () => {
    // 9 Max hooks $72 + 10 frames $29.90 = $101.90
    expect(freeLine(cartLinesDiscountsGenerateRun(input([[MAX_HOOK, 9], [FRAME, 10], [OAK3, 1]])))).toBeDefined();
  });

  test('exactly $99 qualifies', () => {
    expect(freeLine(cartLinesDiscountsGenerateRun(input([[OAK9, 1], [WHITE3, 1]])))).toBeDefined();
  });

  test('no 3-hook Max rack in cart: nothing', () => {
    expect(cartLinesDiscountsGenerateRun(input([[MAX_HOOK, 100], [OAK9, 1]])).operations).toEqual([]);
  });

  test('logged-in customer tagged free-rack-claimed: nothing', () => {
    expect(cartLinesDiscountsGenerateRun(input([[MAX_HOOK, 100], [WHITE3, 1]], { tagged: true })).operations).toEqual([]);
  });

  test('discount not set up as a product discount: nothing', () => {
    expect(cartLinesDiscountsGenerateRun(input([[OAK9, 1], [OAK3, 1]], { classes: ['ORDER'] })).operations).toEqual([]);
  });
});
