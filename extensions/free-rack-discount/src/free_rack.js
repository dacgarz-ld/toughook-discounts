// Free 3-hook rack promo (holiday 2026): with $99+ in the cart, one 3-hook Max
// rack (white or oak) is free.
//
// Why a function: Shopify's built-in Buy X get Y only counts full-price items
// toward the $99, and almost every hook order is already volume-discounted, so
// hook buyers never qualified. Functions can't see other discounts' results
// (they all run side by side), so the $99 is worked out here by re-applying the
// hook volume tiers. KEEP CONFIG.hookTiers IN SYNC with the volume discounts in
// Shopify admin (261024, 262549, 265099, 26100249, 26250499, 26500).

export const CONFIG = {
  threshold: 99,
  message: 'Free 3-hook rack over $99',
  // PerfectFit Toughook Rack (Max Hook), 3 hooks: White (COMRL-3-XL), Oak (COMRL-3-XL-OAK)
  freeRackVariantIds: [
    'gid://shopify/ProductVariant/42790350291184',
    'gid://shopify/ProductVariant/42790359630064',
  ],
  // [min total hooks, % off], highest first. Counted across every product in the
  // "Individual Coat Hanging Hooks" collection (see the input query).
  hookTiers: [
    [500, 50],
    [250, 48],
    [100, 46],
    [50, 44],
    [25, 42],
    [10, 40],
  ],
};

export function hookTierPercent(totalHooks) {
  const tier = CONFIG.hookTiers.find(([min]) => totalHooks >= min);
  return tier ? tier[1] : 0;
}

const isVariant = (line) => line.merchandise?.__typename === 'ProductVariant';
const isHook = (line) => isVariant(line) && line.merchandise.product?.inAnyCollection === true;
const isFreeRack = (line) => isVariant(line) && CONFIG.freeRackVariantIds.includes(line.merchandise.id);

/** Cart total (in cents) after hook volume tiers, leaving out one free-rack unit. */
export function qualifyingSpendCents(lines, rackLineId) {
  const totalHooks = lines.filter(isHook).reduce((n, l) => n + l.quantity, 0);
  const pct = hookTierPercent(totalHooks);
  return lines.reduce((sum, l) => {
    const qty = l.id === rackLineId ? l.quantity - 1 : l.quantity;
    const lineCents = Math.round(Number(l.cost.amountPerQuantity.amount) * 100) * qty;
    return sum + (isHook(l) ? Math.round((lineCents * (100 - pct)) / 100) : lineCents);
  }, 0);
}

/** Returns the cart line to make free (one unit of it), or null. */
export function findFreeRackLine(cart) {
  // Logged-in customers who already claimed one (tag added by a Shopify Flow).
  if (cart.buyerIdentity?.customer?.hasAnyTag) return null;
  const rackLine = cart.lines.find(isFreeRack);
  if (!rackLine) return null;
  return qualifyingSpendCents(cart.lines, rackLine.id) >= CONFIG.threshold * 100 ? rackLine : null;
}
