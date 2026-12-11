import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, SignJWT } from 'jose';
import { authenticate, checkOrigin } from '../src/auth.js';

const env = { ACCESS_TEAM_DOMAIN: 'example.cloudflareaccess.com', ACCESS_AUD: 'aud-1' };
const { publicKey, privateKey } = await generateKeyPair('RS256');
const token = (o = {}) => new SignJWT({ email: 'reader@example.com', ...o.claims }).setProtectedHeader({ alg: 'RS256' })
  .setIssuer(o.iss ?? 'https://example.cloudflareaccess.com').setAudience(o.aud ?? 'aud-1').setExpirationTime(o.exp ?? '5m').sign(o.key ?? privateKey);
const login = (jwt, e = env, url = 'https://app.example.com/') =>
  authenticate(new Request(url, { headers: jwt ? { 'cf-access-jwt-assertion': jwt } : {} }), e, publicKey);

test('a valid login is accepted', async () => assert.equal(await login(await token()), 'reader@example.com'));
test('everything else is refused', async () => {
  const bad = [undefined, 'nonsense', await token({ aud: 'other' }), await token({ iss: 'https://evil.example.com' }),
    await token({ exp: Math.floor(Date.now() / 1000) - 60 }), await token({ key: (await generateKeyPair('RS256')).privateKey }), await token({ claims: { email: '' } })];
  for (const jwt of bad) await assert.rejects(login(jwt), { status: 401 });
});
test('refuses everyone if the login is not set up', () => assert.rejects(login(undefined, {}), { status: 503 }));
test('the developer login only works on this computer', async () => {
  assert.equal(await login(undefined, { DEV_USER: 'dev' }, 'http://localhost:8787/'), 'dev');
  await assert.rejects(login(undefined, { DEV_USER: 'dev' }), { status: 503 });
});
test('changes from other websites are blocked', () => {
  const req = origin => new Request('https://app.example.com/api/items', { method: 'POST', headers: { origin } });
  assert.throws(() => checkOrigin(req('https://evil.example.com')), { status: 403 });
  checkOrigin(req('https://app.example.com'));
});
