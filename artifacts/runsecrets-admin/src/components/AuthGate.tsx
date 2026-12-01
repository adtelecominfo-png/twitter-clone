import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Eye, EyeOff, KeyRound, LockKeyhole, ShieldCheck } from 'lucide-react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import type { AdminRole } from '@/lib/adminApi';

type AccessState =
  | { kind: 'checking' }
  | { kind: 'setup-required'; pendingFactorId?: string }
  | { kind: 'enrolling'; factorId: string; qrCode: string; secret: string }
  | { kind: 'challenge'; factorId: string }
  | { kind: 'authorized'; role: AdminRole }
  | { kind: 'denied' }
  | { kind: 'error'; message: string };

export function AuthGate({
  children,
}: {
  children: (role: AdminRole) => ReactNode;
}) {
  const [session, setSession] = useState<Session | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [access, setAccess] = useState<AccessState>({ kind: 'checking' });

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;
      if (error) setAccess({ kind: 'error', message: error.message });
      setSession(data.session);
      setLoaded(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (!nextSession) setAccess({ kind: 'checking' });
    });
    return () => {
      mounted = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const refreshAccess = useCallback(async () => {
    setAccess({ kind: 'checking' });
    const { data: aal, error: aalError } =
      await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aalError) {
      setAccess({ kind: 'error', message: aalError.message });
      return;
    }

    if (aal.currentLevel !== 'aal2') {
      const { data: factors, error: factorError } = await supabase.auth.mfa.listFactors();
      if (factorError) {
        setAccess({ kind: 'error', message: factorError.message });
        return;
      }
      const verified = factors.totp.find((factor) => factor.status === 'verified');
      if (verified) {
        setAccess({ kind: 'challenge', factorId: verified.id });
      } else {
        const pending = factors.totp.find((factor) => factor.status !== 'verified');
        setAccess({
          kind: 'setup-required',
          ...(pending ? { pendingFactorId: pending.id } : {}),
        });
      }
      return;
    }

    const [
      { data: admin, error: adminError },
      { data: moderator, error: modError },
      { data: schoolReviewer, error: reviewerError },
    ] =
      await Promise.all([
        supabase.rpc('is_admin'),
        supabase.rpc('is_moderator'),
        supabase.rpc('is_school_reviewer'),
      ]);
    if (adminError || modError || reviewerError) {
      setAccess({
        kind: 'error',
        message: (adminError ?? modError ?? reviewerError)?.message ?? 'Could not verify admin access.',
      });
      return;
    }
    if (admin) setAccess({ kind: 'authorized', role: 'admin' });
    else if (moderator) setAccess({ kind: 'authorized', role: 'moderator' });
    else if (schoolReviewer) setAccess({ kind: 'authorized', role: 'school_reviewer' });
    else setAccess({ kind: 'denied' });
  }, []);

  useEffect(() => {
    if (session) void refreshAccess();
    else if (loaded) setAccess({ kind: 'checking' });
  }, [session?.access_token, session?.user.id, loaded, refreshAccess]);

  if (!loaded) return <FullScreenMessage label="Checking secure session" />;
  if (!session) return <SignIn />;
  if (access.kind === 'authorized') return children(access.role);
  if (access.kind === 'checking') return <FullScreenMessage label="Verifying account security" />;
  if (access.kind === 'denied') {
    return (
      <AuthFrame>
        <div className="security-mark"><LockKeyhole size={23} /></div>
        <p className="eyebrow">Restricted area</p>
        <h1>This account doesn’t have admin access</h1>
        <p className="auth-copy">
          Admin tools are limited to approved RUNSecrets staff accounts. Your student
          identity and private messages are not shown here.
        </p>
        <button className="button button-quiet full-width" onClick={() => void supabase.auth.signOut()}>
          Sign out
        </button>
      </AuthFrame>
    );
  }
  if (access.kind === 'error') {
    return (
      <AuthFrame>
        <div className="security-mark warning"><LockKeyhole size={23} /></div>
        <p className="eyebrow">Security check paused</p>
        <h1>We couldn’t verify this session</h1>
        <p className="auth-error">{access.message}</p>
        <div className="button-row">
          <button className="button button-primary" onClick={() => void refreshAccess()}>Try again</button>
          <button className="button button-quiet" onClick={() => void supabase.auth.signOut()}>Sign out</button>
        </div>
      </AuthFrame>
    );
  }
  return (
    <MfaSetup
      access={access}
      email={session.user.email ?? 'Signed-in account'}
      refreshAccess={refreshAccess}
      onSignOut={() => void supabase.auth.signOut()}
      onFactorUpdated={(next) => setAccess(next)}
    />
  );
}

function SignIn() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setSubmitting(false);
    if (signInError) setError(signInError.message);
  }

  return (
    <AuthFrame>
      <div className="security-mark"><ShieldCheck size={24} /></div>
      <p className="eyebrow">RUNSecrets staff</p>
      <h1>Safety console</h1>
      <p className="auth-copy">Sign in with an approved staff account. Multi-factor authentication is required.</p>
      <form className="stack-form" onSubmit={submit}>
        <label className="field-label" htmlFor="admin-email">Email</label>
        <input
          id="admin-email"
          className="text-input"
          type="email"
          value={email}
          autoComplete="username"
          onChange={(event) => setEmail(event.target.value)}
          required
        />
        <label className="field-label" htmlFor="admin-password">Password</label>
        <div className="password-field">
          <input
            id="admin-password"
            className="text-input"
            type={showPassword ? 'text' : 'password'}
            value={password}
            autoComplete="current-password"
            onChange={(event) => setPassword(event.target.value)}
            required
          />
          <button
            type="button"
            className="icon-button password-toggle"
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            onClick={() => setShowPassword((value) => !value)}
          >
            {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="button button-primary full-width" disabled={submitting}>
          {submitting ? 'Signing in…' : 'Continue securely'}
        </button>
      </form>
      <a className="back-link" href="/">Back to RUNSecrets</a>
    </AuthFrame>
  );
}

function MfaSetup({
  access,
  email,
  refreshAccess,
  onSignOut,
  onFactorUpdated,
}: {
  access: Extract<AccessState, { kind: 'setup-required' | 'enrolling' | 'challenge' }>;
  email: string;
  refreshAccess: () => Promise<void>;
  onSignOut: () => void;
  onFactorUpdated: (next: AccessState) => void;
}) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function beginEnrollment(restartFactorId?: string) {
    setBusy(true);
    setError('');
    if (restartFactorId) {
      const { error: removeError } = await supabase.auth.mfa.unenroll({
        factorId: restartFactorId,
      });
      if (removeError) {
        setError(removeError.message);
        setBusy(false);
        return;
      }
    }
    const { data, error: enrollError } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: 'RUNSecrets Safety Console',
      issuer: 'RUNSecrets',
    });
    setBusy(false);
    if (enrollError) {
      setError(enrollError.message);
      return;
    }
    onFactorUpdated({
      kind: 'enrolling',
      factorId: data.id,
      qrCode: data.totp.qr_code,
      secret: data.totp.secret,
    });
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (access.kind !== 'enrolling' && access.kind !== 'challenge') return;
    setBusy(true);
    setError('');
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
      factorId: access.factorId,
      code: code.replace(/\s/g, ''),
    });
    setBusy(false);
    if (verifyError) {
      setError('That code didn’t work. Check your authenticator and try the current code.');
      return;
    }
    setCode('');
    await refreshAccess();
  }

  const enrolling = access.kind === 'enrolling';

  return (
    <AuthFrame>
      <div className="security-mark"><KeyRound size={23} /></div>
      <p className="eyebrow">{enrolling ? 'Set up two-step sign-in' : 'MFA required'}</p>
      <h1>{enrolling ? 'Connect an authenticator' : 'Verify it’s you'}</h1>
      <p className="auth-copy">
        {enrolling
          ? 'Scan the QR code with an authenticator app. Admin access stays locked until you verify a code.'
          : `Enter the current six-digit code for ${email}.`}
      </p>

      {access.kind === 'setup-required' && (
        <div className="mfa-start">
          <p className="muted-copy">
            Admin and moderator actions require a verified authenticator. This security
            check is also enforced by the database.
          </p>
          <button
            className="button button-primary full-width"
            disabled={busy}
            onClick={() => void beginEnrollment(access.pendingFactorId)}
          >
            {busy
              ? 'Preparing setup…'
              : access.pendingFactorId
                ? 'Restart authenticator setup'
                : 'Set up authenticator'}
          </button>
          {access.pendingFactorId && (
            <p className="helper-copy">An unfinished setup was found. Restarting removes only that unverified factor.</p>
          )}
        </div>
      )}

      {access.kind === 'enrolling' && (
        <div className="qr-panel">
          <img src={access.qrCode} alt="Authenticator setup QR code" />
          <details>
            <summary>Can’t scan the code?</summary>
            <code className="secret-code">{access.secret}</code>
          </details>
        </div>
      )}

      {(access.kind === 'enrolling' || access.kind === 'challenge') && (
        <form className="stack-form" onSubmit={verify}>
          <label className="field-label" htmlFor="totp-code">6-digit authenticator code</label>
          <input
            id="totp-code"
            className="text-input code-input"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]{6,8}"
            maxLength={8}
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/[^0-9 ]/g, '').slice(0, 8))}
            required
          />
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button className="button button-primary full-width" disabled={busy || code.replace(/\s/g, '').length < 6}>
            {busy ? 'Verifying…' : enrolling ? 'Finish secure setup' : 'Verify and continue'}
          </button>
        </form>
      )}
      {access.kind === 'setup-required' && error && <p className="auth-error" role="alert">{error}</p>}
      <button className="text-button sign-out-link" onClick={onSignOut}>Sign out</button>
    </AuthFrame>
  );
}

function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <main className="auth-screen">
      <a className="brand-lockup" href="/" aria-label="RUNSecrets home">
        <img src={`${import.meta.env.BASE_URL}runsecrets.svg`} alt="" />
        <span>RUN<span className="brand-accent">Secrets</span><small>STAFF ACCESS</small></span>
      </a>
      <section className="auth-card">{children}</section>
      <p className="auth-footnote">Student safety tools · Access is monitored</p>
    </main>
  );
}

function FullScreenMessage({ label }: { label: string }) {
  return (
    <main className="auth-screen">
      <div className="loading-mark"><ShieldCheck size={22} /><span>{label}</span></div>
    </main>
  );
}
