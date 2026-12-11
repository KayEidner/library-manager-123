import { createRemoteJWKSet, jwtVerify } from 'jose';
import { HttpError } from './http.js';

let keys, keysFor;

/** Returns the signed-in user's email, or throws. Refuses everyone if Access is not configured. */
export async function authenticate(request, env, testKeys) {
  // Only for `wrangler dev` on this computer; DEV_USER lives in the untracked .dev.vars file.
  const host = new URL(request.url).hostname;
  if (env.DEV_USER && (host === 'localhost' || host === '127.0.0.1')) return env.DEV_USER;

  const team = env.ACCESS_TEAM_DOMAIN, audience = env.ACCESS_AUD;
  if (!team || !audience) throw new HttpError(503, 'login_not_configured');

  const token = request.headers.get('cf-access-jwt-assertion');
  if (!token) throw new HttpError(401, 'login_required');
  const issuer = `https://${team}`;
  if (keysFor !== issuer) {
    keys = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
    keysFor = issuer;
  }
  try {
    const { payload } = await jwtVerify(token, testKeys ?? keys, { issuer, audience, algorithms: ['RS256'], requiredClaims: ['exp'] });
    if (!payload.email) throw new Error('no email');
    return payload.email;
  } catch {
    throw new HttpError(401, 'login_required');
  }
}

/** Blocks changes triggered by other websites. */
export function checkOrigin(request) {
  if (request.method === 'GET' || request.method === 'HEAD') return;
  const origin = request.headers.get('origin');
  const site = request.headers.get('sec-fetch-site');
  if ((origin && origin !== new URL(request.url).origin) || (site && site !== 'same-origin' && site !== 'none')) {
    throw new HttpError(403, 'wrong_origin');
  }
}
