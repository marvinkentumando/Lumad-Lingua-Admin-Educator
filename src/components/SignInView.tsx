import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  Mail,
} from 'lucide-react';

interface SignInViewProps {
  onGoogleSignIn: () => Promise<void>;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onPasswordReset: (email: string) => Promise<void>;
  initialNotice?: string | null;
}

type AuthMode = 'signin' | 'reset';

export function SignInView({
  onGoogleSignIn,
  onEmailSignIn,
  onPasswordReset,
  initialNotice = null,
}: SignInViewProps) {
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(null);
    setSuccess(null);
    setPassword('');
  };

  const handleGoogle = async () => {
    setGoogleLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await onGoogleSignIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('Please enter your email address.');
      return;
    }

    if (mode === 'reset') {
      setLoading(true);
      try {
        await onPasswordReset(trimmedEmail);
        setSuccess(
          `Password reset link sent to ${trimmedEmail}. Please check your inbox and spam folder.`
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to send password reset email.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setLoading(true);
    try {
      await onEmailSignIn(trimmedEmail, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid email or password.');
    } finally {
      setLoading(false);
    }
  };

  const busy = loading || googleLoading;

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-forest-900 p-4 py-10">
      {/* Decorative ambient glows */}
      <div className="pointer-events-none absolute -top-32 -left-32 h-96 w-96 rounded-full bg-forest-500/30 blur-3xl" />
      <div className="pointer-events-none absolute -right-32 -bottom-32 h-96 w-96 rounded-full bg-gold-500/20 blur-3xl" />

      <div className="brand-modal relative z-10 w-full max-w-md border-2 border-gold-500/30 bg-cream-surface p-7 sm:p-9">
        {/* Logo & Heading */}
        <div className="text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-[20px] border-2 border-gold-400 bg-forest-700 text-gold-400 shadow-[0_4px_0_0_#1E3A22]">
            <img
              src="/assets/aistudio/Untitled_Design__4__64ed2115.png"
              alt="Lumad Lingua Logo"
              className="h-12 w-12 rounded-[14px] object-cover border border-gold-400"
            />
          </div>

          <h1 className="mt-5 font-display text-2xl font-extrabold tracking-tight text-cream-text sm:text-3xl">
            Lumad Lingua
          </h1>
          <p className="mt-1.5 text-xs font-semibold text-cream-text2">
            Admin &amp; Educator Console — Mansaka Curriculum
          </p>
        </div>

        {mode === 'reset' ? (
          <div className="mt-6 flex items-center justify-between border-b border-cream-border pb-3">
            <div>
              <h2 className="font-display text-base font-bold text-cream-text">Reset Password</h2>
              <p className="text-xs text-cream-text2">
                Enter your account email to receive a reset link.
              </p>
            </div>
            <button
              type="button"
              onClick={() => switchMode('signin')}
              disabled={busy}
              className="inline-flex items-center gap-1 rounded-[10px] px-2.5 py-1.5 text-xs font-bold text-forest-600 hover:bg-cream-tint"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back</span>
            </button>
          </div>
        ) : (
          <div className="mt-6 border-b border-cream-border pb-3 text-left">
            <h2 className="font-display text-base font-bold text-cream-text">
              Staff Console Sign In
            </h2>
            <p className="mt-0.5 text-xs text-cream-text2">
              Authorized staff accounts are provisioned by an Administrator. Learners register and study in the mobile app.
            </p>
          </div>
        )}

        {initialNotice && !error && !success && (
          <div className="mt-4 rounded-[14px] border border-gold-400/50 bg-gold-100/70 px-3.5 py-2.5 text-xs font-semibold text-gold-900">
            {initialNotice}
          </div>
        )}

        {error && (
          <div
            className="mt-4 rounded-[14px] border border-semantic-red/30 bg-semantic-red/10 px-3.5 py-2.5 text-xs font-bold text-semantic-red-dark"
            role="alert"
          >
            {error}
          </div>
        )}

        {success && (
          <div
            className="mt-4 flex items-start gap-2 rounded-[14px] border border-semantic-green/30 bg-semantic-green/10 px-3.5 py-2.5 text-xs font-bold text-semantic-green-dark"
            role="status"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{success}</span>
          </div>
        )}

        {/* Email & Password Form */}
        <form onSubmit={handleSubmit} className="mt-5 space-y-4 text-left">
          <div>
            <label htmlFor="auth-email" className="block text-xs font-bold text-cream-text">
              Email Address
            </label>
            <div className="relative mt-1.5">
              <Mail
                className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-cream-text3"
                aria-hidden="true"
              />
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@domain.com"
                className="brand-input w-full py-2.5 pr-3.5 pl-10 text-sm"
                disabled={busy}
                required
              />
            </div>
          </div>

          {mode !== 'reset' && (
            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="auth-password" className="block text-xs font-bold text-cream-text">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => switchMode('reset')}
                  disabled={busy}
                  className="text-xs font-bold text-forest-500 hover:text-forest-400 hover:underline"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative mt-1.5">
                <Lock
                  className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-cream-text3"
                  aria-hidden="true"
                />
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="brand-input w-full py-2.5 pr-10 pl-10 text-sm"
                  disabled={busy}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute top-1/2 right-3 -translate-y-1/2 rounded-md p-1 text-cream-text3 hover:text-cream-text"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="brand-btn-primary flex w-full items-center justify-center gap-2 py-3 text-sm disabled:opacity-50"
          >
            {mode === 'signin' ? (
              <>
                <LogIn className="h-4 w-4 text-gold-400" aria-hidden="true" />
                <span>{loading ? 'Signing in...' : 'Sign In'}</span>
              </>
            ) : (
              <>
                <Mail className="h-4 w-4 text-gold-400" aria-hidden="true" />
                <span>{loading ? 'Sending link...' : 'Send Reset Link'}</span>
              </>
            )}
          </button>
        </form>

        {mode !== 'reset' && (
          <>
            <div className="relative my-5 flex items-center">
              <div className="flex-1 border-t border-cream-border" />
              <span className="px-3 text-[11px] font-bold uppercase tracking-wider text-cream-text3">
                or
              </span>
              <div className="flex-1 border-t border-cream-border" />
            </div>

            <button
              type="button"
              onClick={handleGoogle}
              disabled={busy}
              className="brand-btn-gold flex w-full items-center justify-center gap-3 py-3 text-sm font-extrabold disabled:opacity-50"
            >
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#EA4335"
                  d="M12 5c1.6 0 3 .6 4.1 1.6l3.1-3.1C17.3 1.8 14.8 1 12 1 7.4 1 3.5 3.6 1.6 7.4l3.7 2.9C6.2 7.3 8.9 5 12 5z"
                />
                <path
                  fill="#4285F4"
                  d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.7l3.7 2.9c2.2-2 3.7-5 3.7-8.8z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.3 14.7c-.2-.7-.4-1.5-.4-2.7s.2-2 .4-2.7L1.6 6.4C.6 8.4 0 10.6 0 13s.6 4.6 1.6 6.6l3.7-2.9z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3.1 0-5.8-2.3-6.7-5.3L1.6 15.9C3.5 19.7 7.4 23 12 23z"
                />
              </svg>
              <span>{googleLoading ? 'Signing in...' : 'Continue with Google'}</span>
            </button>
          </>
        )}

        <p className="mt-6 text-center text-[11px] text-cream-text3">
          Restricted access for authorized Administrators and Educators of Lumad Lingua.
        </p>
      </div>
    </div>
  );
}
