# Toughook Discounts

Private Shopify app for the Toughook USA store. It holds one discount function
and has no admin UI or server.

## free-rack-discount

**Free 3-hook rack over $99.** One 3-hook Max rack, white (`COMRL-3-XL`) or oak
(`COMRL-3-XL-OAK`), is free when the rest of the cart comes to $99 or more.

- **The $99 counts what the customer pays, after hook volume discounts.** A
  function can't see other discounts' results, so it re-applies the hook tiers
  itself. **If the hook tiers in Shopify admin change, update `CONFIG.hookTiers` in
  `extensions/free-rack-discount/src/free_rack.js` and redeploy.**

  | Hooks in cart | Off | Shopify discount |
  |---|---|---|
  | 10–24 | 40% | 261024 |
  | 25–49 | 42% | 262549 |
  | 50–99 | 44% | 265099 |
  | 100–249 | 46% | 26100249 |
  | 250–499 | 48% | 26250499 |
  | 500+ | 50% | 26500 |

  Hooks are the products in the "Individual Coat Hanging Hooks" collection, the
  same collection the tiers use. Everything else counts at its normal price.
- **The free rack itself doesn't count** toward the $99. A second rack does.
- **It isn't applied for logged-in customers tagged `free-rack-claimed`.** The
  Shopify Flow "Free rack: tag claimers + flag repeats" adds that tag. Guests
  still get it, and the Flow flags repeat guest orders.

This replaces the built-in Buy X get Y discount, which only counted full-price
items toward the $99. Hooks are almost always volume-discounted, so hook orders
never qualified.

## Setup (first time)

Run these in this folder from your own terminal, because the Shopify CLI needs
your login.

1. `npm install`
2. `npx shopify app config link`: choose **Create a new app**, name it
   "Toughook Discounts", and pick the organization that owns the Toughook store.
   This fills in `client_id` in `shopify.app.toml`.
3. `npx shopify app deploy`: builds and releases the function.
4. Install the app on the store: Dev Dashboard → Toughook Discounts →
   **Install app** → choose toughook-us.
5. Create the discount. Use the client ID and secret from Dev Dashboard →
   Toughook Discounts → Settings, and paste them in at the prompt, not into a
   file:

   ```sh
   SHOPIFY_STORE=toughook-us.myshopify.com SHOPIFY_CLIENT_ID=... SHOPIFY_CLIENT_SECRET=... node scripts/create-discount.mjs --check
   SHOPIFY_STORE=toughook-us.myshopify.com SHOPIFY_CLIENT_ID=... SHOPIFY_CLIENT_SECRET=... node scripts/create-discount.mjs
   ```

6. In Shopify admin → Discounts, **deactivate the old built-in "Free 3-hook rack
   over $99" (Buy X get Y)**. Keep the new one, which shows as an app discount.
7. Test with a fresh cart: 100 Max hooks + the white 3-hook rack should make the
   rack $0. 9 Max + 9 Standard hooks + the rack should not (that's $75.60
   after the 40% tier).

## Changing it

- Code: `extensions/free-rack-discount/src/free_rack.js`
- Tests: `npm test`. They use carts checked against the live store.
- Release: `npx shopify app deploy`. Changes are live within a minute or two.
  The discount itself doesn't need to be recreated.
- Ending the promo: deactivate or delete the discount in Shopify admin.
