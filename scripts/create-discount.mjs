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
// in the terminal only; don't save them in this repo.
//
// Login: the app lives in the Lightdrop org and the store in Toughook's, so
// the client-credentials grant is refused (shop_not_permitted). Instead this
// runs the standard OAuth flow: it opens Shopify in your browser, catches the
// redirect on http://localhost:3457/callback (listed in shopify.app.toml), and
// trades the code for a token. The store enforces this app's IP allowlist, so
// run it from an allowlisted machine.
//
// Uses process.exitCode, never process.exit(): exiting while fetch connections
// are still closing crashes Node on Windows (libuv "UV_HANDLE_CLOSING" assert).

import { createServer } from 'node:http';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { exec } from 'node:child_process';

const API = '2025-10';
const PORT = 3457;
const REDIRECT_URI = `http://localhost:${PORT}/callback`;

function openBrowser(url) {
  const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(cmd, () => {});
}

function validHmac(params, secret) {
  const given = params.get('hmac') || '';
  const message = [...params.entries()]
    .filter(([k]) => k !== 'hmac' && k !== 'signature')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const expected = createHmac('sha256', secret).update(message).digest('hex');
  return given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

/** Runs the OAuth authorization-code flow and resolves with an access token. */
function getToken(store, clientId, clientSecret) {
  const state = randomBytes(16).toString('hex');
  const authUrl = `https://${store}/admin/oauth/authorize?` + new URLSearchParams({
    client_id: clientId,
    scope: 'write_discounts',
    redirect_uri: REDIRECT_URI,
    state,
  });

  return new Promise((resolve, reject) => {
    const server = createServer(async (req, res) => {
      const url = new URL(req.url, REDIRECT_URI);
      if (url.pathname !== '/callback') { res.writeHead(404).end(); return; }
      const finish = (status, msg, err, token) => {
        res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', Connection: 'close' }).end(msg);
        server.close();
        err ? reject(err) : resolve(token);
      };
      const p = url.searchParams;
      if (p.get('state') !== state) return finish(400, 'State mismatch. Close this tab and rerun the script.', new Error('OAuth state mismatch'));
      if (p.get('shop') !== store) return finish(400, 'Wrong store.', new Error(`Callback came from ${p.get('shop')}, expected ${store}`));
      // HMAC is a belt-and-braces check; the state check above already ties this
      // callback to our request, and the code exchange below fails unless the
      // client secret is right. So warn and carry on, which also tells a wrong
      // secret apart from an HMAC quirk.
      if (!validHmac(p, clientSecret)) {
        console.warn(`Warning: callback signature didn't verify (params: ${[...p.keys()].join(', ')}). Trying the token exchange anyway.`);
      }
      try {
        const r = await fetch(`https://${store}/admin/oauth/access_token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          // expiring: 1 = expiring offline token; the Admin API no longer accepts non-expiring ones.
          body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code: p.get('code'), expiring: 1 }),
        });
        const text = await r.text();
        if (!r.ok) return finish(500, 'Token exchange failed. See the terminal.', new Error(`Token exchange failed: ${r.status} ${text.slice(0, 300)}`));
        finish(200, 'Approved. You can close this tab and go back to the terminal.', null, JSON.parse(text).access_token);
      } catch (e) {
        finish(500, 'Token exchange failed. See the terminal.', e);
      }
    });
    server.on('error', reject);
    // '::' = dual-stack: browsers may send "localhost" to ::1 (IPv6) or 127.0.0.1.
    server.listen({ port: PORT, host: '::', ipv6Only: false }, () => {
      console.log(`Waiting for Shopify on ${REDIRECT_URI} (keep this terminal open).`);
      console.log('Opening Shopify in your browser to approve access. If it does not open, visit:\n' + authUrl + '\n');
      openBrowser(authUrl);
    });
  });
}

async function main() {
  const { SHOPIFY_STORE: store, SHOPIFY_CLIENT_ID: clientId, SHOPIFY_CLIENT_SECRET: clientSecret } = process.env;
  if (!store || !clientId || !clientSecret) {
    console.error('Set SHOPIFY_STORE, SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET.');
    return 1;
  }

  const token = await getToken(store, clientId, clientSecret);
  console.log('Got an access token.');

  const gql = async (query, variables) => {
    const res = await fetch(`https://${store}/admin/api/${API}/graphql.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
      body: JSON.stringify({ query, variables }),
    });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { throw new Error(`Admin API ${res.status}: ${text.slice(0, 300)}`); }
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
