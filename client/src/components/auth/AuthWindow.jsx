import { useEffect, useState } from 'react';
import { CircleCheck, Eye, EyeOff, HardHat, Landmark, ShieldCheck, UserRound } from 'lucide-react';
import { api } from '../../lib/citizenApi.js';
import { authenticateAccount, clearAccount, isCurrentAccount, saveAccount, useAccount, validAccount } from '../../lib/accountApi.js';
import { GlowButton } from '../ui/GlowButton.jsx';

const labels = {
  citizen: 'Citizen Portal',
  contractor: 'Contractor Portal',
  govt: 'BBMP Govt Command',
};
const demoLabels = {
  citizen: 'Demo Login · Citizen',
  contractor: 'Demo Login · Contractor',
  govt: 'Demo Login · BBMP Officer',
};
const input = 'w-full min-h-11 rounded-xl border border-white/12 bg-[#0b0b0e] px-3 py-2 font-mono text-sm text-white placeholder:text-zinc-600 focus:border-[#ff4d2e] focus:outline-none';
const empty = { name: '', email: '', password: '', phone: '', address: '' };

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
        if (user.role !== role || user.id !== session.user.id) {
          clearAccount(token);
        } else {
          setVerified({ token, user });
          setFailure(null);
        }
      }).catch((error) => {
        if (controller.signal.aborted || !isCurrentAccount(token)) return;
        if ([401, 403].includes(error.status)) {
          clearAccount(token);
        } else {
          setFailure({ token, message: error.message });
        }
      });
    };
    verify();
    window.addEventListener('online', verify);
    return () => { controller.abort(); window.removeEventListener('online', verify); };
  }, [token, role, attempt]);

  if (!token) return <AuthWindow key={role} role={role} onSuccess={(result) => setVerified(result)} />;
  if (verified?.token === token) return children({ ...session, user: verified.user ?? session.user });
  return (
    <section className="hardware-tile mx-auto max-w-[28rem] p-6 font-mono text-xs uppercase tracking-wider text-zinc-400" aria-live="polite">
      {failure?.token === token ? (
        <>
          <p role="alert" className="text-rose-300">{failure.message}</p>
          <GlowButton className="mt-3" variant="secondary" onClick={() => { setFailure(null); setAttempt((value) => value + 1); }}>Retry</GlowButton>
        </>
      ) : (
        <p>Checking your session…</p>
      )}
    </section>
  );
}

export function AuthWindow({ role, onSuccess }) {
  const isGovt = role === 'govt';
  const [tab, setTab] = useState('login');
  const [fields, setFields] = useState(empty);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const register = !isGovt && tab === 'register';
  const RoleIcon = role === 'citizen' ? UserRound : role === 'govt' ? Landmark : HardHat;

  function update(event) {
    const { name, value } = event.target;
    setFields((previous) => ({ ...previous, [name]: value }));
    setError('');
  }

  async function submit(action) {
    const name = fields.name.trim();
    const email = fields.email.trim();
    const phone = fields.phone.trim();
    const address = fields.address.trim();

    if (action !== 'demo-login' && name.length < 2) {
      setError('Enter at least two characters for your name.');
      return;
    }
    if (action === 'register' && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\+?[\d ()-]+$/.test(phone) || !/^\d{10,15}$/.test(phone.replace(/\D/g, '')) || address.length < 5 || fields.password.length < 6)) {
      setError('Enter a valid email address, a phone number with 10 to 15 digits, an address of at least five characters, and a password of at least six characters.');
      return;
    }

    setBusy(action);
    setError('');
    setNotice('');

    try {
      if (action === 'demo-login') {
        const result = await api('/auth/demo-login', { body: { role } });
        if (!validAccount(result, role)) throw new Error('Demo login is unavailable right now.');
        if (role === 'govt') {
          try { sessionStorage.setItem('tarmac.govt.session', JSON.stringify(result)); } catch { /* Ignore storage errors. */ }
        }
        saveAccount(result);
        onSuccess(result);
        return;
      }

      if (action === 'register') {
        await api('/auth/register', {
          body: { role, name, email, password: fields.password, phone, address },
        });
        // Do NOT auto-login after registration: prompt user to sign in with their registered credentials.
        setTab('login');
        setFields((previous) => ({ ...previous, name, password: '', phone: '', address: '' }));
        setShow(false);
        setNotice('Account created successfully. Please sign in with your registered credentials.');
        return;
      }

      const result = await authenticateAccount('login', { role, name, password: fields.password });
      onSuccess(result);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <section aria-labelledby="account-title" className="hardware-tile mx-auto max-w-[28rem] space-y-5 p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/[0.06] px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-zinc-200">
          <RoleIcon size={14} className="text-[#ff4d2e]" aria-hidden="true" />
          {labels[role]}
        </span>
        <span className="signal-dot" aria-hidden="true" />
      </div>

      <div>
        <h1 id="account-title" className="font-dot text-2xl font-bold uppercase leading-tight tracking-[0.03em] text-white">
          {register ? 'Create Account' : isGovt ? 'Officer Access' : 'Sign In'}
        </h1>
        <p className="mt-1.5 font-mono text-xs leading-5 text-zinc-400">
          {register
            ? 'Register your credentials. You will be prompted to sign in afterward.'
            : isGovt
              ? 'Government command access is restricted. Use demo login to demonstrate this view.'
              : 'Enter your registered name and password to continue.'}
        </p>
      </div>

      {!isGovt && (
        <div role="group" aria-label="Account action" className="flex gap-1 rounded-2xl border border-white/10 bg-black/40 p-1">
          {[['login', 'Sign In'], ['register', 'Create Account']].map(([key, label]) => (
            <button
              type="button"
              key={key}
              aria-pressed={tab === key}
              disabled={!!busy}
              onClick={() => {
                setTab(key);
                setError('');
                setNotice('');
                setShow(false);
                setFields((previous) => ({ ...previous, password: '' }));
              }}
              className={'min-h-10 flex-1 rounded-xl px-2 font-mono text-[11px] font-bold uppercase tracking-wider transition-colors ' +
                (tab === key ? 'bg-[#ff4d2e] text-white shadow-[0_0_14px_rgba(255,77,46,0.45)]' : 'text-zinc-400 hover:text-white')}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {notice && (
        <p role="status" className="flex items-start gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/15 p-3 font-mono text-xs font-semibold text-emerald-200">
          <CircleCheck size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </p>
      )}

      {!isGovt && (
        <form className="grid gap-3.5" onSubmit={(event) => { event.preventDefault(); if (!busy) submit(tab); }}>
          <label className="grid gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
            {register ? 'Full Name' : 'Registered Name'}
            <input name="name" required minLength={2} maxLength={120} autoComplete={register ? 'name' : 'username'} placeholder="e.g. Sanjay Rao" className={input} value={fields.name} onChange={update} />
          </label>
          {register && (
            <>
              <label className="grid gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                Email ID
                <input name="email" required type="email" maxLength={254} autoComplete="email" placeholder="name@example.com" className={input} value={fields.email} onChange={update} />
              </label>
              <label className="grid gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                Phone Number
                <input name="phone" required type="tel" maxLength={30} autoComplete="tel" placeholder="+91 98765 43210" className={input} value={fields.phone} onChange={update} />
              </label>
              <label className="grid gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                Address
                <input name="address" required minLength={5} maxLength={500} autoComplete="street-address" placeholder="Bengaluru address" className={input} value={fields.address} onChange={update} />
              </label>
            </>
          )}
          <div>
            <label htmlFor="account-password" className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">Password</label>
            <div className="relative mt-1.5">
              <input
                id="account-password"
                name="password"
                required
                minLength={register ? 6 : undefined}
                maxLength={128}
                type={show ? 'text' : 'password'}
                autoComplete={register ? 'new-password' : 'current-password'}
                placeholder="••••••"
                className={input + ' pr-12'}
                value={fields.password}
                onChange={update}
              />
              <button
                type="button"
                className="absolute inset-y-0 right-0 grid w-11 place-items-center text-zinc-400 hover:text-white"
                aria-label={show ? 'Hide password' : 'Show password'}
                onClick={() => setShow(!show)}
              >
                {show ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>
          {error && <p role="alert" className="rounded-xl border border-rose-400/35 bg-rose-500/15 p-3 font-mono text-xs font-semibold text-rose-200">{error}</p>}
          <GlowButton type="submit" className="mt-1 w-full" loading={busy === tab} disabled={!!busy}>
            {register ? 'Create Account' : 'Sign In'}
          </GlowButton>
        </form>
      )}

      {isGovt && error && (
        <p role="alert" className="rounded-xl border border-rose-400/35 bg-rose-500/15 p-3 font-mono text-xs font-semibold text-rose-200">{error}</p>
      )}

      <div className={isGovt ? 'space-y-2' : 'border-t border-white/[0.08] pt-4'}>
        <p className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">Demo Access</p>
        <GlowButton
          className="w-full"
          variant={isGovt ? 'primary' : 'secondary'}
          loading={busy === 'demo-login'}
          disabled={!!busy}
          onClick={() => submit('demo-login')}
        >
          <ShieldCheck size={15} aria-hidden="true" />
          {demoLabels[role]}
        </GlowButton>
      </div>
    </section>
  );
}

export function AccountChip({ session }) {
  const { user } = session;
  return (
    <details className="hardware-tile min-w-0 max-w-full rounded-2xl px-3 py-2">
      <summary className="cursor-pointer break-words font-mono text-xs font-bold text-zinc-100">{user.name}</summary>
      <dl className="my-2 grid gap-1 break-words font-mono text-[11px] text-zinc-400">
        {user.phone && <div><dt className="uppercase text-zinc-500">Phone</dt><dd>{user.phone}</dd></div>}
        {user.address && <div><dt className="uppercase text-zinc-500">Address</dt><dd>{user.address}</dd></div>}
        {user.demo && <div className="text-[#ff7b61]">Demo account</div>}
      </dl>
      <GlowButton variant="secondary" onClick={() => clearAccount(session.token)}>Sign Out</GlowButton>
    </details>
  );
}
