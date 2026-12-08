// Creates the automatic "Free 3-hook rack over $99" discount backed by this
// app's free-rack-discount function. Run once, after `shopify app deploy` and
// after the app is installed on the store.
//
//   PowerShell:
//     $env:SHOPIFY_STORE="toughook-us.myshopify.com"
//     $env:SHOPIFY_CLIENT_ID="..."; $env:SHOPIFY_CLIENT_SECRET="..."
//     node scripts/create-discount.mjs --check   # only lists the function, creates nothing
//     node scripts/create-discount.mjs           # creates it
//
// Client ID / secret: Dev Dashboard → Toughook Discounts → Settings. Set them
// in the terminal only; don't save them in this repo. The store enforces an IP
// allowlist for this app, so run it from an allowlisted machine.
//
// Uses process.exitCode, never process.exit(): exiting while fetch connections
// are still closing crashes Node on Windows (libuv "UV_HANDLE_CLOSING" assert).

const API = '2025-10';

async function main() {
  const { SHOPIFY_STORE: store, SHOPIFY_CLIENT_ID: clientId, SHOPIFY_CLIENT_SECRET: clientSecret } = process.env;
  if (!store || !clientId || !clientSecret) {
    console.error('Set SHOPIFY_STORE, SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET.');
    return 1;
  }

  const tokenRes = await fetch(`https://${store}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }),
  });
  if (!tokenRes.ok) {
    console.error('Token request failed:', tokenRes.status, await tokenRes.text());
    return 1;
  }
  const { access_token: token } = await tokenRes.json();

  const gql = async (query, variables) => {
    const res = await fetch(`https://${store}/admin/api/${API}/graphql.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
      body: JSON.stringify({ query, variables }),
    });
    const json = await res.json();
    if (json.errors) throw new Error(JSON.stringify(json.errors, null, 2));
    return json.data;
  };

  const { shopifyFunctions } = await gql(`{
    shopifyFunctions(first: 25) { nodes { id title apiType app { title } } }
  }`);
  console.log('Functions visible to this app:', shopifyFunctions.nodes.map((f) => `${f.title} (${f.apiType}, ${f.app?.title})`));
  const fn = shopifyFunctions.nodes.find((f) => f.title === 'Free 3-hook rack');
  if (!fn) {
    console.error('free-rack-discount function not found. Did `shopify app deploy` finish, and is the app installed on this store?');
    return 1;
  }
  if (process.argv.includes('--check')) {
    console.log('OK: function found. Run again without --check to create the discount.');
    return 0;
  }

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
    return 1;
  }
  console.log('Created:', r.automaticAppDiscount);
  console.log('Now deactivate the old built-in "Free 3-hook rack over $99" (Buy X get Y) discount in Shopify admin.');
  return 0;
}

main().then(
  (code) => { process.exitCode = code; },
  (err) => { console.error(err.message || err); process.exitCode = 1; },
);
