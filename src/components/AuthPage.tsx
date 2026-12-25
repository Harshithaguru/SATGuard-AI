import { useState, type FormEvent } from 'react';
import { ShieldAlert, Lock, ArrowRight, Eye, EyeOff, Loader2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { firebaseConfigError } from '../lib/firebase.ts';

const AUTH_BACKDROP = '/src/assets/images/orbital_auth_backdrop_1798183540256.jpg';

const SATELLITE_OPTIONS = [
  { id: 'SAT-ALPHA-01', label: 'SAT-ALPHA-01 — Aegis Optical (LEO)' },
  { id: 'SAT-BETA-04', label: 'SAT-BETA-04 — Helios Relay (GEO)' },
  { id: 'SAT-GAMMA-07', label: 'SAT-GAMMA-07 — Vanguard SAR (SSO)' },
];

export function AuthPage({ onSuccess }: { onSuccess: () => void }) {
  const {
    signInWithEmail,
    registerWithEmail,
    signInWithGoogle,
    signInWithGoogleRedirect,
    authBusy,
  } = useAuth();
  const [popupBlocked, setPopupBlocked] = useState(false);
  const [mode, setMode] = useState<'login' | 'register'>(() =>
    window.location.pathname === '/register' ? 'register' : 'login'
  );
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [assignedSat, setAssignedSat] = useState('SAT-ALPHA-01');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const switchMode = (nextMode: 'login' | 'register') => {
    setMode(nextMode);
    setError(null);
    setNotice(null);
    window.history.replaceState({}, '', nextMode === 'register' ? '/register' : '/login');
  };

  const formatAuthError = (err: unknown): string => {
    const code = (err as { code?: string } | null)?.code || '';
    const msg = err instanceof Error ? err.message : String(err);
    const currentHost = typeof window !== 'undefined' ? window.location.hostname : 'this domain';

    if (code === 'auth/unauthorized-domain' || msg.includes('auth/unauthorized-domain')) {
      return `auth/unauthorized-domain: "${currentHost}" is not authorized in Firebase Auth. Add it in Firebase Console → Authentication → Settings → Authorized domains.`;
    }
    if (code === 'auth/invalid-api-key' || msg.includes('auth/invalid-api-key')) {
      return 'auth/invalid-api-key: Your Firebase API key is invalid or missing. Check VITE_FIREBASE_API_KEY / firebase-applet-config.json.';
    }
    if (
      code === 'auth/popup-blocked' ||
      msg.includes('auth/popup-blocked') ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      msg.includes('auth/operation-not-supported-in-this-environment')
    ) {
      return 'Google sign-in popup was blocked by the browser or preview iframe. Allow popups for this site, sign in with Email/Password below, or try redirect sign-in in a standalone tab.';
    }
    if (code === 'auth/popup-closed-by-user' || msg.includes('auth/popup-closed-by-user')) {
      return 'Google sign-in popup was closed before completion. Try again or sign in with Email/Password.';
    }
    if (code === 'auth/operation-not-allowed' || msg.includes('auth/operation-not-allowed')) {
      return 'auth/operation-not-allowed: Email/Password sign-in is not enabled in Firebase Console (Authentication → Sign-in method). Use Google Sign-In above or enable Email/Password.';
    }
    if (
      code === 'auth/invalid-credential' ||
      code === 'auth/wrong-password' ||
      code === 'auth/user-not-found' ||
      msg.includes('auth/invalid-credential') ||
      msg.includes('auth/wrong-password')
    ) {
      return 'Invalid email address or password (auth/invalid-credential). Verify your credentials or create an account.';
    }
    if (code === 'auth/email-already-in-use' || msg.includes('auth/email-already-in-use')) {
      return 'An operator account already exists for that email (auth/email-already-in-use). Switch to Sign In.';
    }
    if (code === 'auth/weak-password' || msg.includes('auth/weak-password')) {
      return 'Password must be at least 6 characters long (auth/weak-password).';
    }
    if (code === 'auth/network-request-failed' || msg.includes('auth/network-request-failed')) {
      return 'Network error contacting Firebase Auth (auth/network-request-failed). Check your internet connection or VPN/firewall.';
    }
    if (code === 'auth/too-many-requests' || msg.includes('auth/too-many-requests')) {
      return 'Too many failed attempts (auth/too-many-requests). Wait a moment before retrying.';
    }
    if (msg.includes('permission-denied') || msg.includes('Missing or insufficient permissions')) {
      return 'Firestore permission-denied while reading or creating your profile. Verify firestore.rules are deployed and your email is verified.';
    }
    return msg.replace(/^Firebase:\s*/i, '').trim();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setPopupBlocked(false);
    try {
      if (mode === 'register') {
        if (fullName.trim().length < 2) {
          setError('Please enter your full name (at least 2 characters).');
          return;
        }
        await registerWithEmail(fullName, email, password, assignedSat);
        setNotice('Account created. Check your inbox to verify your email address for full Firestore write access.');
        onSuccess();
      } else {
        await signInWithEmail(email, password);
        onSuccess();
      }
    } catch (err) {
      console.error('[SATGuard AI AuthPage] Form auth error:', err);
      setError(formatAuthError(err));
    }
  };

  const handleGoogle = async () => {
    setError(null);
    setNotice(null);
    setPopupBlocked(false);
    try {
      await signInWithGoogle();
      onSuccess();
    } catch (err) {
      console.error('[SATGuard AI AuthPage] Google auth error:', err);
      const code = (err as { code?: string } | null)?.code || '';
      const msg = err instanceof Error ? err.message : String(err);
      if (
        code === 'auth/popup-blocked' ||
        msg.includes('auth/popup-blocked') ||
        code === 'auth/operation-not-supported-in-this-environment' ||
        msg.includes('auth/operation-not-supported-in-this-environment')
      ) {
        setPopupBlocked(true);
      }
      setError(formatAuthError(err));
    }
  };

  const handleGoogleRedirect = async () => {
    setError(null);
    setNotice('Redirecting to Google Sign-In...');
    try {
      await signInWithGoogleRedirect();
    } catch (err) {
      console.error('[SATGuard AI AuthPage] Google redirect error:', err);
      setNotice(null);
      setError(formatAuthError(err));
    }
  };

  return (
    <div className="min-h-screen bg-[#07090E] text-slate-100 grid lg:grid-cols-12 items-stretch">
      {/* Left Orbital Photography Column */}
      <div className="hidden lg:flex lg:col-span-6 relative overflow-hidden border-r border-slate-800/80">
        <div className="absolute inset-0 bg-gradient-to-br from-[#07090E] via-[#0E1624] to-[#07090E]" />
        <img
          src={AUTH_BACKDROP}
          alt="Defense communications satellite orbiting Earth along the sunlit atmospheric limb"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center opacity-90"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#07090E]/95 via-[#07090E]/45 to-[#07090E]/30" />
        <div className="relative z-10 flex flex-col justify-between p-12 w-full">
          <div className="flex items-center gap-3 text-slate-100">
            <img
              src="/app-icon.png"
              alt="SATGuard AI icon"
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-lg object-cover shrink-0 border border-slate-700/70"
            />
            <span className="font-display text-xl font-semibold tracking-tight">SATGuard AI</span>
          </div>

          <div className="max-w-lg space-y-5">
            <h1 className="font-display text-4xl xl:text-5xl font-semibold leading-[1.1] tracking-tight text-white">
              Autonomous Satellite Telemetry &amp; Fault Diagnostics
            </h1>
            <p className="text-base text-slate-300 leading-relaxed">
              Multi-operator mission control for real-time orbital health streams, controlled fault injection, and AI-assisted recovery playbooks across LEO, GEO, and SSO assets.
            </p>
            <div className="grid grid-cols-3 gap-6 pt-5 border-t border-slate-700/60">
              <div>
                <p className="font-mono text-2xl font-semibold text-white tabular-nums">3</p>
                <p className="text-xs text-slate-400 mt-0.5">Active orbital assets</p>
              </div>
              <div>
                <p className="font-mono text-2xl font-semibold text-cyan-400 tabular-nums">1.5 s</p>
                <p className="text-xs text-slate-400 mt-0.5">Live SSE cadence</p>
              </div>
              <div>
                <p className="font-mono text-2xl font-semibold text-emerald-400 tabular-nums">RBAC</p>
                <p className="text-xs text-slate-400 mt-0.5">Director &amp; analyst</p>
              </div>
            </div>
            <p className="text-xs font-mono text-amber-300/90 tracking-wide">
              SIMULATED TELEMETRY · Real-time orbital health sandbox (no live spacecraft uplinks)
            </p>
          </div>
        </div>
      </div>

      {/* Right Authentication Form Column */}
      <div className="lg:col-span-6 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md space-y-8">
          <div className="space-y-2">
            <div className="lg:hidden flex items-center gap-2.5">
              <img
                src="/app-icon.png"
                alt="SATGuard AI icon"
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-lg object-cover shrink-0 border border-slate-700/70"
              />
              <p className="font-display text-xl font-semibold tracking-tight text-white">
                SATGuard AI
              </p>
            </div>
            <h2 className="font-display text-2xl font-semibold text-white tracking-tight">
              {mode === 'login' ? 'Operator Sign In' : 'Register Operator Account'}
            </h2>
            <p className="text-sm text-slate-400">
              {mode === 'login'
                ? 'Authenticate to access live telemetry streams and saved incident reports.'
                : 'New accounts are provisioned as Telemetry Analysts. Flight Directors can elevate roles.'}
            </p>
          </div>

          {/* Mode Toggle */}
          <div className="grid grid-cols-2 p-1 bg-[#0D121C] border border-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`py-2 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`py-2 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Create Account
            </button>
          </div>

          {firebaseConfigError && (
            <div className="flex items-start gap-2.5 p-3.5 bg-rose-950/50 border border-rose-500/60 rounded-lg text-sm text-rose-100">
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{firebaseConfigError}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex flex-col gap-2.5 p-3.5 bg-rose-950/40 border border-rose-500/40 rounded-lg text-sm text-rose-200"
            >
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              {popupBlocked && (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handleGoogleRedirect}
                  className="self-start px-3 py-1.5 text-xs font-medium bg-slate-900 border border-rose-400/50 text-rose-100 rounded hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Try Google Redirect Sign-In (non-iframe tab)
                </button>
              )}
            </div>
          )}

          {notice && (
            <div className="p-3.5 bg-cyan-950/40 border border-cyan-500/40 rounded-lg text-sm text-cyan-100">
              {notice}
            </div>
          )}

          {/* Primary Google Sign-In (Verified immediately) */}
          <button
            type="button"
            disabled={authBusy || Boolean(firebaseConfigError)}
            onClick={handleGoogle}
            className="w-full flex items-center justify-center gap-3 py-2.5 px-4 bg-white text-slate-950 font-medium text-sm rounded-md hover:bg-slate-200 transition-colors disabled:opacity-60 cursor-pointer"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
              />
              <path
                fill="#34A853"
                d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
              />
              <path
                fill="#EA4335"
                d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
              />
            </svg>
            Continue with Google
          </button>

          <div className="flex items-center gap-3">
            <div className="h-px flex-1 bg-slate-800" />
            <span className="text-xs text-slate-500">or with email</span>
            <div className="h-px flex-1 bg-slate-800" />
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div className="space-y-1.5">
                <label htmlFor="full-name" className="block text-xs font-medium text-slate-300">
                  Full Name
                </label>
                <input
                  id="full-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Dr. Elena Vance"
                  className="w-full px-3.5 py-2.5 bg-[#0D121C] border border-slate-800 rounded-md text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 transition-colors"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="email" className="block text-xs font-medium text-slate-300">
                Work Email
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="operator@satguard.aero"
                className="w-full px-3.5 py-2.5 bg-[#0D121C] border border-slate-800 rounded-md text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 transition-colors"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="password" className="block text-xs font-medium text-slate-300">
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3.5 py-2.5 pr-10 bg-[#0D121C] border border-slate-800 rounded-md text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {mode === 'register' && (
              <div className="space-y-1.5">
                <label htmlFor="assigned-sat" className="block text-xs font-medium text-slate-300">
                  Primary Assigned Satellite
                </label>
                <select
                  id="assigned-sat"
                  value={assignedSat}
                  onChange={(e) => setAssignedSat(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[#0D121C] border border-slate-800 rounded-md text-sm text-white focus:outline-none focus:border-cyan-500 transition-colors"
                >
                  {SATELLITE_OPTIONS.map((sat) => (
                    <option key={sat.id} value={sat.id}>
                      {sat.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="submit"
              disabled={authBusy}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-cyan-500 text-slate-950 font-semibold text-sm rounded-md hover:bg-cyan-400 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {authBusy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Authenticating...
                </>
              ) : (
                <>
                  {mode === 'login' ? 'Sign In to Console' : 'Create Operator Account'}
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="flex items-center gap-2 text-xs text-slate-500 pt-2 border-t border-slate-800/80">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>Protected by Firebase Authentication &amp; RBAC Firestore rules.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
