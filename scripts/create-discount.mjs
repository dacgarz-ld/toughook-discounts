// Creates the automatic "Free 3-hook rack over $99" discount backed by this
// app's free-rack-discount function. Run once, after `shopify app deploy` and
// after the app is installed on the store.
//
//   SHOPIFY_STORE=toughook-us.myshopify.com \
//   SHOPIFY_CLIENT_ID=... SHOPIFY_CLIENT_SECRET=... \
//   node scripts/create-discount.mjs            # creates it
//   node scripts/create-discount.mjs --check    # only lists the function, creates nothing
//
// Client ID / secret: Dev Dashboard → Toughook Discounts → Settings. Pass them
// on the command line; don't save them in this repo.

const { SHOPIFY_STORE: store, SHOPIFY_CLIENT_ID: clientId, SHOPIFY_CLIENT_SECRET: clientSecret } = process.env;
if (!store || !clientId || !clientSecret) {
  console.error('Set SHOPIFY_STORE, SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET.');
  process.exit(1);
}
const API = '2025-10';

const tokenRes = await fetch(`https://${store}/admin/oauth/access_token`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }),
});
if (!tokenRes.ok) {
  console.error('Token request failed:', tokenRes.status, await tokenRes.text());
  process.exit(1);
}
const { access_token: token } = await tokenRes.json();

async function gql(query, variables) {
  const res = await fetch(`https://${store}/admin/api/${API}/graphql.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (json.errors) throw new Error(JSON.stringify(json.errors, null, 2));
  return json.data;
}

const { shopifyFunctions } = await gql(`{
  shopifyFunctions(first: 25) { nodes { id title apiType app { title } } }
}`);
const fn = shopifyFunctions.nodes.find((f) => f.title === 'Free 3-hook rack');
console.log('Functions visible to this app:', shopifyFunctions.nodes.map((f) => `${f.title} (${f.apiType}, ${f.app?.title})`));
if (!fn) {
  console.error('free-rack-discount function not found. Did `shopify app deploy` finish, and is the app installed on this store?');
  process.exit(1);
}
if (process.argv.includes('--check')) process.exit(0);

const { discountAutomaticAppCreate: r } = await gql(
  `mutation($d: DiscountAutomaticAppInput!) {
    discountAutomaticAppCreate(automaticAppDiscount: $d) {
      automaticAppDiscount { discountId title status startsAt }
      userErrors { field message }
    }
  }`,
  {
    d: {
      title: 'Free 3-hook rack over $99',
      functionId: fn.id,
      discountClasses: ['PRODUCT'],
      startsAt: new Date().toISOString(),
      // Must stack with the hook volume-tier discounts (those already allow product discounts).
      combinesWith: { productDiscounts: true, orderDiscounts: false, shippingDiscounts: false },
    },
  },
);
if (r.userErrors.length) {
  console.error('Shopify refused:', r.userErrors);
  process.exit(1);
}
console.log('Created:', r.automaticAppDiscount);
console.log('Now deactivate the old built-in "Free 3-hook rack over $99" (Buy X get Y) discount in Shopify admin.');
