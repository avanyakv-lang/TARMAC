import { EvidenceToken } from '../EvidenceImage.jsx';
import { useEffect, useState } from 'react';
import { Eye, EyeOff, HardHat, UserRound } from 'lucide-react';
import { api } from '../../lib/citizenApi.js';
import { authenticateAccount, clearAccount, isCurrentAccount, useAccount, validAccount } from '../../lib/accountApi.js';
import { GlowButton } from '../ui/GlowButton.jsx';

const labels = { citizen: 'Citizen Portal', contractor: 'Contractor Portal' };
const input = 'w-full min-h-11 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-ink';
const empty = { name: '', password: '', phone: '', address: '' };

export function AccountGate({ role, children }) {
  const session = useAccount();
  const token = validAccount(session, role) ? session.token : null;
  const [verified, setVerified] = useState(null);
  const [failure, setFailure] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const verify = () => {
      if (!navigator.onLine) {
        if (isCurrentAccount(token)) setVerified({ token });
        return;
      }
      api('/auth/me', { token, signal: controller.signal }).then((user) => {
        if (controller.signal.aborted || !isCurrentAccount(token)) return;
        if (user.role !== role || user.id !== session.user.id) clearAccount(token);
        else { setVerified({ token, user }); setFailure(null); }
      }).catch((error) => {
        if (controller.signal.aborted || !isCurrentAccount(token)) return;
        if ([401, 403].includes(error.status)) clearAccount(token);
        else setFailure({ token, message: error.message });
      });
    };
    verify();
    window.addEventListener('online', verify);
    return () => { controller.abort(); window.removeEventListener('online', verify); };
  }, [token, role, attempt]); // Identity is fixed by the signed token.

  if (!token) return <AuthWindow key={role} role={role} onSuccess={(result) => setVerified(result)} />;
  if (verified?.token === token) return <EvidenceToken.Provider value={token}>{children({ ...session, user: verified.user ?? session.user })}</EvidenceToken.Provider>;
  return <section className="glass-panel mx-auto max-w-[410px] rounded-3xl p-6 text-sm" aria-live="polite">
    {failure?.token === token ? <><p role="alert">{failure.message}</p><GlowButton className="mt-3" variant="secondary" onClick={() => { setFailure(null); setAttempt((value) => value + 1); }}>Retry</GlowButton></> : <p>Checking your session…</p>}
  </section>;
}

export function AuthWindow({ role, onSuccess }) {
  const [tab, setTab] = useState('login');
  const [fields, setFields] = useState(empty);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [demo, setDemo] = useState(false);
  const register = tab === 'register';
  const RoleIcon = role === 'citizen' ? UserRound : HardHat;
  useEffect(() => {
    const controller = new AbortController();
    api('/health', { signal: controller.signal }).then((health) => setDemo(health.demo_mode === true)).catch(() => {});
    return () => controller.abort();
  }, []);

  function update(event) {
    const { name, value } = event.target;
    setFields((previous) => ({ ...previous, [name]: value }));
    setError('');
  }

  async function submit(action) {
    const name = fields.name.trim();
    const phone = fields.phone.trim();
    const address = fields.address.trim();
    if (action !== 'demo-login' && name.length < 2) { setError('Enter at least two characters for your name.'); return; }
    if (action === 'register' && (!/^\+?[\d ()-]+$/.test(phone) || !/^\d{10,15}$/.test(phone.replace(/\D/g, '')) || address.length < 5 || fields.password.length < 6)) {
      setError('Enter a phone number with 10 to 15 digits, an address of at least five characters, and a password of at least six characters.');
      return;
    }
    setBusy(action);
    setError('');
    try {
      const body = action === 'demo-login' ? { role } : {
        role, name, password: fields.password, ...(register ? { phone, address } : {}),
      };
      onSuccess(await authenticateAccount(action, body));
    } catch (failure) { setError(failure.message); }
    finally { setBusy(''); }
  }

  return <section aria-labelledby="account-title" className="glass-panel mx-auto max-w-[410px] rounded-3xl p-5 sm:p-7">
    <span className="inline-flex items-center gap-2 rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-800"><RoleIcon size={16} aria-hidden="true" />{labels[role]}</span>
    <h1 id="account-title" className="mt-4 text-2xl font-bold tracking-tight">{register ? 'Create your account' : 'Sign in to TARMAC'}</h1>
    <div role="group" aria-label="Account action" className="mt-4 flex gap-1 rounded-2xl bg-slate-100 p-1">
      {[['login', 'Sign In'], ['register', 'Create Account']].map(([key, label]) => <button type="button" key={key} aria-pressed={tab === key} disabled={!!busy}
        onClick={() => { setTab(key); setError(''); setShow(false); setFields((previous) => ({ ...previous, password: '' })); }}
        className={'min-h-11 flex-1 rounded-xl px-2 text-xs font-bold ' + (tab === key ? 'bg-white text-ink shadow-sm' : 'text-slate-600')}>{label}</button>)}
    </div>
    <form className="mt-5 grid gap-3" onSubmit={(event) => { event.preventDefault(); if (!busy) submit(tab); }}>
      <label className="grid gap-1 text-sm font-semibold">{register ? 'Full Name' : 'Name'}
        <input name="name" required minLength={2} maxLength={120} autoComplete={register ? 'name' : 'username'} className={input} value={fields.name} onChange={update} />
      </label>
      {register && <>
        <label className="grid gap-1 text-sm font-semibold">Phone Number
          <input name="phone" required type="tel" maxLength={30} autoComplete="tel" placeholder="+91 98765 43210" className={input} value={fields.phone} onChange={update} />
        </label>
        <label className="grid gap-1 text-sm font-semibold">Address
          <input name="address" required minLength={5} maxLength={500} autoComplete="street-address" className={input} value={fields.address} onChange={update} />
        </label>
      </>}
      <div>
        <label htmlFor="account-password" className="text-sm font-semibold">Password</label>
        <div className="relative mt-1">
          <input id="account-password" name="password" required minLength={register ? 6 : undefined} maxLength={128} type={show ? 'text' : 'password'}
            autoComplete={register ? 'new-password' : 'current-password'} className={input + ' pr-12'} value={fields.password} onChange={update} />
          <button type="button" className="absolute inset-y-0 right-0 grid w-11 place-items-center text-slate-700" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}>
            {show ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </div>
      </div>
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm font-semibold text-rose-800">{error}</p>}
      <GlowButton type="submit" className="mt-1 w-full" loading={busy === tab} disabled={!!busy}>{register ? 'Create Account' : 'Sign In'}</GlowButton>
    </form>
    {demo && <div className="mt-5 border-t border-slate-200 pt-3">
      <GlowButton className="w-full" variant="secondary" loading={busy === 'demo-login'} disabled={!!busy} onClick={() => submit('demo-login')}>Continue with Demo Account</GlowButton>
    </div>}
  </section>;
}

export function AccountChip({ session }) {
  const { user } = session;
  return <details className="frosted-chrome min-w-0 max-w-full rounded-2xl px-3 py-2">
    <summary className="cursor-pointer break-words text-sm font-bold">{user.name}</summary>
    <dl className="my-2 grid gap-1 break-words text-xs text-slate-700">
      {user.phone && <div><dt className="font-bold">Phone</dt><dd>{user.phone}</dd></div>}
      {user.address && <div><dt className="font-bold">Address</dt><dd>{user.address}</dd></div>}
      {user.demo && <div>Demo account</div>}
    </dl>
    <GlowButton variant="secondary" onClick={() => clearAccount(session.token)}>Sign Out</GlowButton>
  </details>;
}
