import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  applyActionCode,
  confirmPasswordReset,
  verifyPasswordResetCode,
} from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  MailCheck,
  RefreshCw,
} from 'lucide-react';
import { auth } from '../lib/firebase';

export interface PendingAuthAction {
  mode: 'verifyEmail' | 'resetPassword' | 'recoverEmail';
  oobCode: string;
}

interface AuthActionViewProps {
  action: PendingAuthAction;
  onVerified?: (email?: string) => void;
  onPasswordResetCompleted?: (email: string) => void;
  onDone: () => void;
}

function formatActionError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';
  switch (code) {
    case 'auth/expired-action-code':
      return 'This verification or reset link has expired. Please request a new link and try again.';
    case 'auth/invalid-action-code':
      return 'This link is invalid or has already been used. Single-use security links cannot be reused.';
    case 'auth/user-disabled':
      return 'This account has been disabled or suspended. Contact an administrator.';
    case 'auth/user-not-found':
      return 'The account associated with this link could not be found.';
    case 'auth/weak-password':
      return 'Please choose a stronger password (at least 8 characters with uppercase, lowercase, and a number).';
    default:
      return err instanceof Error ? err.message : 'Unable to process this security action link.';
  }
}

export function validateStrongPassword(password: string): string | null {
  if (password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must include uppercase, lowercase, and at least one number.';
  }
  return null;
}

export function AuthActionView({
  action,
  onVerified,
  onPasswordResetCompleted,
  onDone,
}: AuthActionViewProps) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'success' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [targetEmail, setTargetEmail] = useState<string>('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const processedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const key = `${action.mode}:${action.oobCode}`;
    if (processedKeyRef.current === key) return;
    processedKeyRef.current = key;

    let cancelled = false;

    const run = async () => {
      setStatus('loading');
      setErrorMessage(null);
      try {
        if (action.mode === 'verifyEmail' || action.mode === 'recoverEmail') {
          await applyActionCode(auth, action.oobCode);
          let verifiedEmail: string | undefined;
          if (auth.currentUser) {
            await auth.currentUser.reload();
            await auth.currentUser.getIdToken(true);
            verifiedEmail = auth.currentUser.email ?? undefined;
          }
          if (cancelled) return;
          setStatus('success');
          onVerified?.(verifiedEmail);
          return;
        }

        if (action.mode === 'resetPassword') {
          const email = await verifyPasswordResetCode(auth, action.oobCode);
          if (cancelled) return;
          setTargetEmail(email);
          setStatus('ready');
        }
      } catch (err) {
        if (cancelled) return;
        setErrorMessage(formatActionError(err));
        setStatus('error');
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [action.mode, action.oobCode, onVerified]);

  const handleResetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const strengthErr = validateStrongPassword(newPassword);
    if (strengthErr) {
      setErrorMessage(strengthErr);
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await confirmPasswordReset(auth, action.oobCode, newPassword);
      setStatus('success');
      if (targetEmail) {
        onPasswordResetCompleted?.(targetEmail);
      }
    } catch (err) {
      setErrorMessage(formatActionError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-forest-900 p-4 py-10">
      <div className="pointer-events-none absolute -top-32 -left-32 h-96 w-96 rounded-full bg-forest-500/30 blur-3xl" />
      <div className="pointer-events-none absolute -right-32 -bottom-32 h-96 w-96 rounded-full bg-gold-500/20 blur-3xl" />

      <div className="brand-modal relative z-10 w-full max-w-md border-2 border-gold-500/30 bg-cream-surface p-7 sm:p-9">
        <div className="text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-[20px] border-2 border-gold-400 bg-forest-700 text-gold-400 shadow-[0_4px_0_0_#1E3A22]">
            <img
              src="/assets/aistudio/Untitled_Design__4__64ed2115.png"
              alt="Lumad Lingua Logo"
              className="h-12 w-12 rounded-[14px] border border-gold-400 object-cover"
            />
          </div>

          <h1 className="mt-5 font-display text-2xl font-extrabold tracking-tight text-cream-text">
            {action.mode === 'resetPassword'
              ? 'Reset Your Password'
              : action.mode === 'recoverEmail'
                ? 'Email Recovery'
                : 'Email Verification'}
          </h1>
          <p className="mt-1 text-xs font-semibold text-cream-text2">
            Lumad Lingua Security Verification
          </p>
        </div>

        {status === 'loading' && (
          <div className="mt-8 flex flex-col items-center justify-center gap-3 py-6 text-center">
            <RefreshCw className="h-7 w-7 animate-spin text-forest-600" aria-hidden="true" />
            <p className="text-sm font-semibold text-cream-text2">
              Validating your security link...
            </p>
          </div>
        )}

        {status === 'error' && (
          <div className="mt-6 space-y-5">
            <div
              className="flex items-start gap-3 rounded-[16px] border border-semantic-red/35 bg-semantic-red/10 p-4 text-left text-xs font-medium text-semantic-red-dark"
              role="alert"
            >
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-bold">Link Verification Failed</p>
                <p className="leading-relaxed">{errorMessage}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={onDone}
              className="brand-btn-primary flex w-full items-center justify-center gap-2 py-3 text-sm"
            >
              <ArrowLeft className="h-4 w-4 text-gold-400" aria-hidden="true" />
              <span>Return to Lumad Lingua</span>
            </button>
          </div>
        )}

        {status === 'success' && (
          <div className="mt-6 space-y-5">
            <div
              className="flex items-start gap-3 rounded-[16px] border border-semantic-green/35 bg-semantic-green/10 p-4 text-left text-xs font-medium text-semantic-green-dark"
              role="status"
            >
              {action.mode === 'resetPassword' ? (
                <KeyRound className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              ) : (
                <MailCheck className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              )}
              <div className="space-y-1">
                <p className="font-bold">
                  {action.mode === 'resetPassword'
                    ? 'Password Successfully Updated'
                    : 'Email Address Verified'}
                </p>
                <p className="leading-relaxed">
                  {action.mode === 'resetPassword'
                    ? `Your password${targetEmail ? ` for ${targetEmail}` : ''} has been updated and this reset link is now invalidated. You can sign in with your new password.`
                    : 'Your email address has been validated. You can now return to Lumad Lingua with full verified access.'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onDone}
              className="brand-btn-primary flex w-full items-center justify-center gap-2 py-3 text-sm"
            >
              <CheckCircle2 className="h-4 w-4 text-gold-400" aria-hidden="true" />
              <span>Continue to Lumad Lingua</span>
            </button>
          </div>
        )}

        {status === 'ready' && action.mode === 'resetPassword' && (
          <form onSubmit={handleResetSubmit} className="mt-6 space-y-4 text-left">
            {targetEmail && (
              <div className="rounded-[14px] border border-cream-border bg-cream-tint/60 px-3.5 py-2.5 text-xs">
                <span className="font-semibold text-cream-text2">Account: </span>
                <span className="font-bold text-cream-text">{targetEmail}</span>
              </div>
            )}

            {errorMessage && (
              <div
                className="rounded-[14px] border border-semantic-red/30 bg-semantic-red/10 px-3.5 py-2.5 text-xs font-bold text-semantic-red-dark"
                role="alert"
              >
                {errorMessage}
              </div>
            )}

            <div>
              <label htmlFor="reset-new-password" className="block text-xs font-bold text-cream-text">
                New Password
              </label>
              <div className="relative mt-1.5">
                <Lock
                  className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-cream-text3"
                  aria-hidden="true"
                />
                <input
                  id="reset-new-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min. 8 chars (A-Z, a-z, 0-9)"
                  className="brand-input w-full py-2.5 pr-10 pl-10 text-sm"
                  disabled={submitting}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute top-1/2 right-3 -translate-y-1/2 rounded-md p-1 text-cream-text3 hover:text-cream-text"
                  aria-label={showPassword ? 'Hide new password' : 'Show new password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="reset-confirm-password" className="block text-xs font-bold text-cream-text">
                Confirm New Password
              </label>
              <div className="relative mt-1.5">
                <Lock
                  className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-cream-text3"
                  aria-hidden="true"
                />
                <input
                  id="reset-confirm-password"
                  type={showConfirm ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your new password"
                  className="brand-input w-full py-2.5 pr-10 pl-10 text-sm"
                  disabled={submitting}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((prev) => !prev)}
                  className="absolute top-1/2 right-3 -translate-y-1/2 rounded-md p-1 text-cream-text3 hover:text-cream-text"
                  aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                >
                  {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="brand-btn-primary flex w-full items-center justify-center gap-2 py-3 text-sm disabled:opacity-50"
            >
              <KeyRound className="h-4 w-4 text-gold-400" aria-hidden="true" />
              <span>{submitting ? 'Updating Password...' : 'Save New Password'}</span>
            </button>

            <button
              type="button"
              onClick={onDone}
              disabled={submitting}
              className="brand-btn-secondary w-full py-2.5 text-xs font-bold"
            >
              Cancel &amp; Return to Sign In
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
