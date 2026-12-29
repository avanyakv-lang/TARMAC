import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { hashPassword, verifyPassword } from '../utils/password.js';
import { choice, payload, requireThat } from '../utils/http.js';

const accountRoles = ['citizen', 'contractor'];
const duplicate = 'An account with this name already exists.';
const invalid = 'Invalid name or password.';

function accountRole(role) {
  requireThat(role !== 'govt', 403, 'Government accounts use government sign-in.');
  return choice(role, 'Role', accountRoles);
}

function field(value, min, max, label) {
  const cleaned = typeof value === 'string' ? value.trim() : '';
  requireThat(cleaned.length >= min && cleaned.length <= max && !/[\x00-\x1f\x7f]/.test(cleaned),
    400, label + ' must contain ' + min + ' to ' + max + ' characters.');
  return cleaned;
}

export function authRoutes({ store, auth }) {
  const router = Router();
  router.post('/auth/demo-login', auth.demoLogin);
  router.post('/auth/register', async (req, res) => {
    const body = payload(req.body);
    const role = accountRole(body.role);
    const name = field(body.name, 2, 120, 'Name');
    const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
    requireThat(phone.length <= 30 && /^\+?[\d ()-]+$/.test(phone) && /^\d{10,15}$/.test(phone.replace(/\D/g, '')),
      400, 'Enter a phone number with 10 to 15 digits.');
    const address = field(body.address, 5, 500, 'Address');
    requireThat(typeof body.password === 'string' && body.password.length >= 6 && body.password.length <= 128,
      400, 'Password must contain 6 to 128 characters.');

    const id = randomUUID();
    const password_hash = hashPassword(body.password);
    let user;
    try {
      user = await store.transaction(async (tx) => {
        await tx.lockRegistration();
        requireThat(!(await tx.findUsersByName(name, role)).length, 409, duplicate);
        return tx.insert('users', {
          id, name, email: id + '@accounts.tarmac.invalid', role, phone, address, password_hash,
          ...(role === 'contractor' ? { kyc_tier: 1, completed_jobs_count: 0, trust_score: 70 } : {}),
        });
      });
    } catch (error) {
      requireThat(error.code !== '23505' || error.constraint !== 'users_role_normalized_name_idx', 409, duplicate);
      throw error;
    }
    res.status(201).set('Cache-Control', 'no-store').json(auth.session(user));
  });

  // Government accounts must already be provisioned by an administrator.
  router.post('/auth/government-login', async (req, res) => {
    const body = payload(req.body);
    const name = field(body.name, 2, 120, 'Name');
    requireThat(typeof body.password === 'string' && body.password.length <= 128, 401, invalid);
    const users = await store.findUsersByName(name, 'govt');
    const user = users.length === 1 ? users[0] : null;
    requireThat(verifyPassword(body.password, user?.password_hash) && user?.role === 'govt', 401, invalid);
    res.set('Cache-Control', 'no-store').json(auth.session(user));
  });

  router.post('/auth/login', async (req, res) => {
    const body = payload(req.body);
    const role = body.role === undefined ? undefined : choice(body.role, 'Role', [...accountRoles, 'govt']);
    const name = field(body.name, 2, 120, 'Name');
    requireThat(typeof body.password === 'string' && body.password.length <= 128, 401, invalid);
    const users = await store.findUsersByName(name, role);
    const user = users.length === 1 ? users[0] : null;
    requireThat(verifyPassword(body.password, user?.password_hash) && (accountRoles.includes(user.role) || role === 'govt'), 401, invalid);
    res.set('Cache-Control', 'no-store').json(auth.session(user));
  });
  router.get('/auth/me', auth.roles('citizen', 'contractor', 'govt'), (req, res) => {
    res.set('Cache-Control', 'no-store').json(req.user);
  });
  return router;
}
