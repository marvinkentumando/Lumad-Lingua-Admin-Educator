import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  ShieldAlert,
} from 'lucide-react';
import { validateStrongPassword } from './AuthActionView';

interface ForcePasswordChangeViewProps {
  email: string;
  displayName?: string | null;
  tempPasswordExpiresAt?: string;
  onCompletePasswordChange: (currentTempPassword: string, newPassword: string) => Promise<void>;
  onRequestPasswordReset: (email: string) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function ForcePasswordChangeView({
  email,
  displayName,
  tempPasswordExpiresAt,
  onCompletePasswordChange,
  onRequestPasswordReset,
  onSignOut,
}: ForcePasswordChangeViewProps) {
  const [currentTempPassword, setCurrentTempPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetSentNotice, setResetSentNotice] = useState<string | null>(null);

  const isExpired = useMemo(() => {
    if (!tempPasswordExpiresAt) return false;
    const ms = Date.parse(tempPasswordExpiresAt);
    return Number.isFinite(ms) && ms < Date.now();
  }, [tempPasswordExpiresAt]);

  const formattedExpiry = useMemo(() => {
    if (!tempPasswordExpiresAt) return null;
    const d = new Date(tempPasswordExpiresAt);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  }, [tempPasswordExpiresAt]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!currentTempPassword) {
      setError('Please enter the temporary password sent to your email.');
      return;
    }
    if (currentTempPassword === newPassword) {
      setError('Your new password must be different from your temporary password.');
      return;
    }
    const strengthErr = validateStrongPassword(newPassword);
    if (strengthErr) {
      setError(strengthErr);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }

    setSaving(true);
    try {
      await onCompletePasswordChange(currentTempPassword, newPassword);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setSaving(false);
    }
  };

  const handleSendReset = async () => {
    if (!email) return;
    setSendingReset(true);
    setError(null);
    setResetSentNotice(null);
    try {
      await onRequestPasswordReset(email);
      setResetSentNotice(
        `A password reset link has been sent to ${email}. Use that link to set a new password, then sign back in.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send password reset email.');
    } finally {
      setSendingReset(false);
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
            {isExpired ? 'Temporary Credentials Expired' : 'Password Change Required'}
          </h1>
          <p className="mt-1.5 text-xs font-semibold text-cream-text2">
            {displayName ? `${displayName} (${email})` : email}
          </p>
        </div>

        {isExpired ? (
          <div className="mt-6 space-y-4">
            <div
              className="flex items-start gap-3 rounded-[16px] border border-semantic-red/35 bg-semantic-red/10 p-4 text-left text-xs font-medium text-semantic-red-dark"
              role="alert"
            >
              <Clock className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-bold">Temporary password validity window ended</p>
                <p className="leading-relaxed">
                  Your administrator-issued temporary credentials expired
                  {formattedExpiry ? ` on ${formattedExpiry}` : ''}. For your security, request a fresh password reset link via email to activate your account.
                </p>
              </div>
            </div>

            {error && (
              <div
                className="rounded-[14px] border border-semantic-red/30 bg-semantic-red/10 px-3.5 py-2.5 text-xs font-bold text-semantic-red-dark"
                role="alert"
              >
                {error}
              </div>
            )}

            {resetSentNotice && (
              <div
                className="flex items-start gap-2 rounded-[14px] border border-semantic-green/35 bg-semantic-green/10 px-3.5 py-2.5 text-xs font-bold text-semantic-green-dark"
                role="status"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{resetSentNotice}</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleSendReset()}
              disabled={sendingReset}
              className="brand-btn-primary flex w-full items-center justify-center gap-2 py-3 text-sm disabled:opacity-50"
            >
              <Mail className="h-4 w-4 text-gold-400" aria-hidden="true" />
              <span>{sendingReset ? 'Sending Reset Email...' : 'Send Password Reset Email'}</span>
            </button>

            <button
              type="button"
              onClick={() => void onSignOut()}
              className="brand-btn-secondary w-full py-2.5 text-sm font-bold"
            >
              Sign Out
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4 text-left">
            <div className="flex items-start gap-2.5 rounded-[14px] border border-gold-400/60 bg-gold-50 p-3.5 text-xs text-gold-900">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-gold-800" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-bold">First-Login Security Lock</p>
                <p className="leading-relaxed">
                  You must replace your one-time temporary password before accessing any Lumad Lingua features.
                  {formattedExpiry ? ` Temporary credentials expire on ${formattedExpiry}.` : ''}
                </p>
              </div>
            </div>

            {error && (
              <div
                className="flex items-start gap-2 rounded-[14px] border border-semantic-red/30 bg-semantic-red/10 px-3.5 py-2.5 text-xs font-bold text-semantic-red-dark"
                role="alert"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div>
              <label htmlFor="force-temp-pw" className="block text-xs font-bold text-cream-text">
                Current Temporary Password
              </label>
              <div className="relative mt-1.5">
                <Lock
                  className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-cream-text3"
                  aria-hidden="true"
                />
                <input
                  id="force-temp-pw"
                  type={showCurrent ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={currentTempPassword}
                  onChange={(e) => setCurrentTempPassword(e.target.value)}
                  placeholder="Enter temporary password from email"
                  className="brand-input w-full py-2.5 pr-10 pl-10 text-sm"
                  disabled={saving}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowCurrent((p) => !p)}
                  className="absolute top-1/2 right-3 -translate-y-1/2 rounded-md p-1 text-cream-text3 hover:text-cream-text"
                  aria-label={showCurrent ? 'Hide temporary password' : 'Show temporary password'}
                >
                  {showCurrent ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="force-new-pw" className="block text-xs font-bold text-cream-text">
                New Personal Password
              </label>
              <div className="relative mt-1.5">
                <KeyRound
                  className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-cream-text3"
                  aria-hidden="true"
                />
                <input
                  id="force-new-pw"
                  type={showNew ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min. 8 chars (A-Z, a-z, 0-9)"
                  className="brand-input w-full py-2.5 pr-10 pl-10 text-sm"
                  disabled={saving}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowNew((p) => !p)}
                  className="absolute top-1/2 right-3 -translate-y-1/2 rounded-md p-1 text-cream-text3 hover:text-cream-text"
                  aria-label={showNew ? 'Hide new password' : 'Show new password'}
                >
                  {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] font-medium text-cream-text2">
                <li className={newPassword.length >= 8 ? 'font-bold text-semantic-green-dark' : ''}>
                  • At least 8 characters
                </li>
                <li className={/[A-Z]/.test(newPassword) ? 'font-bold text-semantic-green-dark' : ''}>
                  • 1 uppercase letter
                </li>
                <li className={/[a-z]/.test(newPassword) ? 'font-bold text-semantic-green-dark' : ''}>
                  • 1 lowercase letter
                </li>
                <li className={/[0-9]/.test(newPassword) ? 'font-bold text-semantic-green-dark' : ''}>
                  • 1 number
                </li>
              </ul>
            </div>

            <div>
              <label htmlFor="force-confirm-pw" className="block text-xs font-bold text-cream-text">
                Confirm New Password
              </label>
              <div className="relative mt-1.5">
                <KeyRound
                  className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-cream-text3"
                  aria-hidden="true"
                />
                <input
                  id="force-confirm-pw"
                  type={showConfirm ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your new password"
                  className="brand-input w-full py-2.5 pr-10 pl-10 text-sm"
                  disabled={saving}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((p) => !p)}
                  className="absolute top-1/2 right-3 -translate-y-1/2 rounded-md p-1 text-cream-text3 hover:text-cream-text"
                  aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                >
                  {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="brand-btn-primary flex w-full items-center justify-center gap-2 py-3 text-sm disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4 text-gold-400" aria-hidden="true" />
              <span>{saving ? 'Updating Password...' : 'Update Password & Unlock Account'}</span>
            </button>

            <button
              type="button"
              onClick={() => void onSignOut()}
              disabled={saving}
              className="brand-btn-secondary w-full py-2.5 text-xs font-bold"
            >
              Sign Out
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
