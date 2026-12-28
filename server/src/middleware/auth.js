import jwt from 'jsonwebtoken';
import { choice, payload, requireThat } from '../utils/http.js';

const issuer = 'tarmac-civic';
const audience = 'tarmac-api';
const roles = ['citizen', 'govt', 'contractor'];
const demoSecret = 'tarmac_dev_secret';

function publicProfile(user) {
  const { password_hash, email, ...profile } = user;
  const demo = !password_hash && email.endsWith('@demo.tarmac.test');
  return { ...profile, demo, ...(demo ? { email } : {}) };
}

export function createAuth(store, { demoMode, secret = process.env.JWT_SECRET || (demoMode ? demoSecret : '') }) {
  if (!demoMode && (secret === demoSecret || Buffer.byteLength(secret) < 32)) {
    throw Object.assign(new Error('JWT_SECRET must contain at least 32 bytes when demo mode is disabled'), { code: 'JWT_SECRET_INVALID' });
  }

  function session(user) {
    const token = jwt.sign({ role: user.role }, secret, {
      algorithm: 'HS256', subject: user.id, issuer, audience, expiresIn: '8h',
    });
    return { token, user: publicProfile(user) };
  }

  return {
    session,
    demoLogin: async (req, res) => {
      requireThat(demoMode, 404, 'Route not found');
      const { role, email } = payload(req.body);
      choice(role, 'role', roles);
      requireThat(email === undefined || typeof email === 'string' && email.length <= 254, 400, 'email is invalid');
      const users = await store.list('users', { role });
      const selected = email
        ? users.find((user) => user.email.toLowerCase() === email.trim().toLowerCase() && user.email.endsWith('@demo.tarmac.test'))
        : users.find((user) => user.email.endsWith('@demo.tarmac.test'));
      requireThat(selected, 404, 'Demo profile not found');
      res.set('Cache-Control', 'no-store').json(session(selected));
    },
    roles: (...allowed) => async (req, _res, next) => {
      const match = req.get('Authorization')?.match(/^Bearer (\S+)$/i);
      requireThat(match, 401, 'Bearer token is required');
      let claims;
      try {
        claims = jwt.verify(match[1], secret, { algorithms: ['HS256'], issuer, audience });
      } catch {
        requireThat(false, 401, 'Invalid or expired token');
      }
      requireThat(typeof claims.sub === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(claims.sub), 401, 'Invalid token subject');
      const user = await store.get('users', claims.sub);
      requireThat(user && user.role === claims.role, 401, 'Token no longer identifies an active user');
      requireThat(allowed.includes(user.role), 403, 'This role cannot perform the requested action');
      req.user = publicProfile(user);
      next();
    },
  };
}
