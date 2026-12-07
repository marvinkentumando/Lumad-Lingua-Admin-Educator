import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  MailCheck,
  ShieldCheck,
  User as UserIcon,
  X,
} from 'lucide-react';
import type { AdminRole } from '../types/lumad';
import { useFocusTrap } from '../lib/useFocusTrap';
import { validateStrongPassword } from './AuthActionView';

interface AccountModalProps {
  open: boolean;
  email: string;
  uid: string;
  displayName: string;
  emailVerified: boolean;
  providers: string[];
  role: AdminRole;
  verificationSending: boolean;
  verificationRefreshing: boolean;
  onClose: () => void;
  onUpdateProfile: (displayName: string) => Promise<void>;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  onSendPasswordReset: (email: string) => Promise<void>;
  onResendVerification: () => Promise<void>;
  onRefreshVerification: () => Promise<void>;
}

export function AccountModal({
  open,
  email,
  uid,
  displayName,
  emailVerified,
  providers,
  role,
  verificationSending,
  verificationRefreshing,
  onClose,
  onUpdateProfile,
  onChangePassword,
  onSendPasswordReset,
  onResendVerification,
  onRefreshVerification,
}: AccountModalProps) {
  const [nameInput, setNameInput] = useState(displayName);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileStatus, setProfileStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordStatus, setPasswordStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [sendingReset, setSendingReset] = useState(false);
  const [copiedUid, setCopiedUid] = useState(false);
  const modalRef = useRef<HTMLDivElement | null>(null);

  const hasPasswordProvider = providers.includes('password');

  useEffect(() => {
    if (open) {
      setNameInput(displayName);
      setProfileStatus(null);
      setPasswordStatus(null);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    }
  }, [open, displayName]);

  useFocusTrap({
    open,
    containerRef: modalRef,
    onEscape: onClose,
  });

  if (!open) return null;

  const handleProfileSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed) {
      setProfileStatus({ type: 'error', message: 'Display name cannot be empty.' });
      return;
    }
    setSavingProfile(true);
    setProfileStatus(null);
    try {
      await onUpdateProfile(trimmed);
      setProfileStatus({ type: 'success', message: 'Profile display name updated.' });
    } catch (err) {
      setProfileStatus({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to update display name.',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPasswordStatus(null);
    if (!currentPassword) {
      setPasswordStatus({ type: 'error', message: 'Enter your current password.' });
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordStatus({
        type: 'error',
        message: 'New password must be different from your current password.',
      });
      return;
    }
    const strengthErr = validateStrongPassword(newPassword);
    if (strengthErr) {
      setPasswordStatus({
        type: 'error',
        message: strengthErr,
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordStatus({ type: 'error', message: 'New passwords do not match.' });
      return;
    }
    setSavingPassword(true);
    try {
      await onChangePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordStatus({ type: 'success', message: 'Password updated successfully.' });
    } catch (err) {
      setPasswordStatus({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to update password.',
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSendResetLink = async () => {
    if (!email) return;
    setSendingReset(true);
    setPasswordStatus(null);
    try {
      await onSendPasswordReset(email);
      setPasswordStatus({
        type: 'success',
        message: `Password reset email sent to ${email}.`,
      });
    } catch (err) {
      setPasswordStatus({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to send password reset email.',
      });
    } finally {
      setSendingReset(false);
    }
  };

  const handleCopyUid = async () => {
    try {
      await navigator.clipboard.writeText(uid);
      setCopiedUid(true);
      window.setTimeout(() => setCopiedUid(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const providerLabel = providers
    .map((p) => (p === 'google.com' ? 'Google' : p === 'password' ? 'Email & Password' : p))
    .join(' / ');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-forest-900/55 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={modalRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-modal-title"
        className="brand-modal relative z-10 w-full max-w-xl max-h-[90vh] overflow-y-auto bg-cream-surface p-6 sm:p-7 outline-none"
      >
        <div className="flex items-start justify-between gap-4 border-b border-cream-border pb-4">
          <div>
            <h2 id="account-modal-title" className="font-display text-xl font-bold text-cream-text">
              Account &amp; Security
            </h2>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-cream-text2">
              <span className="font-semibold text-cream-text">{email || 'No email'}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{role}</span>
              {providerLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{providerLabel}</span>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account modal"
            className="rounded-[12px] p-1.5 text-cream-text2 hover:bg-cream-tint hover:text-cream-text"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-6">
          {/* UID & Verification Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-cream-border/70 pb-4 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-bold text-cream-text2">User UID:</span>
              <button
                type="button"
                onClick={() => void handleCopyUid()}
                className="inline-flex items-center gap-1.5 font-mono text-cream-text hover:text-forest-600"
                title="Copy Firebase UID"
              >
                <span>{uid}</span>
                {copiedUid ? (
                  <Check className="h-3.5 w-3.5 text-semantic-green-dark" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5 text-cream-text3" aria-hidden="true" />
                )}
              </button>
            </div>

            <div className="flex items-center gap-1.5 font-semibold">
              {emailVerified ? (
                <span className="inline-flex items-center gap-1.5 text-semantic-green-dark">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>Email Verified</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-gold-800">
                  <MailCheck className="h-4 w-4" aria-hidden="true" />
                  <span>Verification Pending</span>
                </span>
              )}
            </div>
          </div>

          {!emailVerified && (
            <div className="rounded-[16px] border border-gold-400/60 bg-gold-50 p-4 text-xs text-gold-900">
              <p className="font-bold">Verify your email address</p>
              <p className="mt-1 leading-relaxed text-gold-900/90">
                Verify <span className="font-semibold">{email}</span> so server-side admin verification passes seamlessly.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void onResendVerification()}
                  disabled={verificationSending}
                  className="brand-btn-gold whitespace-nowrap px-3.5 py-1.5 text-xs font-bold disabled:opacity-50"
                >
                  {verificationSending ? 'Sending...' : 'Resend Verification Email'}
                </button>
                <button
                  type="button"
                  onClick={() => void onRefreshVerification()}
                  disabled={verificationRefreshing}
                  className="brand-btn-secondary whitespace-nowrap px-3.5 py-1.5 text-xs font-bold disabled:opacity-50"
                >
                  {verificationRefreshing ? 'Checking...' : "I've Verified — Refresh"}
                </button>
              </div>
            </div>
          )}

          {/* Profile Form */}
          <form onSubmit={handleProfileSubmit} className="space-y-3 border-b border-cream-border/70 pb-5">
            <label
              htmlFor="acc-display-name"
              className="flex items-center gap-2 text-sm font-bold text-cream-text"
            >
              <UserIcon className="h-4 w-4 text-forest-600" aria-hidden="true" />
              <span>Display Name</span>
            </label>
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                id="acc-display-name"
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Your full name"
                className="brand-input w-full sm:flex-1 sm:min-w-[200px] px-3.5 py-2 text-sm"
                required
              />
              <button
                type="submit"
                disabled={savingProfile}
                className="brand-btn-primary whitespace-nowrap px-4 py-2 text-xs font-bold disabled:opacity-50"
              >
                {savingProfile ? 'Saving...' : 'Save Name'}
              </button>
            </div>
            {profileStatus && (
              <p
                className={`text-xs font-semibold ${
                  profileStatus.type === 'success' ? 'text-semantic-green-dark' : 'text-semantic-red-dark'
                }`}
                role="status"
              >
                {profileStatus.message}
              </p>
            )}
          </form>

          {/* Password Section */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-cream-text">
                <ShieldCheck className="h-4 w-4 text-forest-600" aria-hidden="true" />
                <h3>Password &amp; Recovery</h3>
              </div>
              {email && (
                <button
                  type="button"
                  onClick={() => void handleSendResetLink()}
                  disabled={sendingReset}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-forest-600 hover:text-forest-500 hover:underline disabled:opacity-50 whitespace-nowrap"
                >
                  <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{sendingReset ? 'Sending...' : 'Email Reset Link'}</span>
                </button>
              )}
            </div>

            {hasPasswordProvider ? (
              <form onSubmit={handlePasswordSubmit} className="space-y-3">
                <div>
                  <label htmlFor="acc-cur-pw" className="block text-xs font-bold text-cream-text">
                    Current Password
                  </label>
                  <div className="relative mt-1">
                    <input
                      id="acc-cur-pw"
                      type={showCurrentPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Enter current password"
                      className="brand-input w-full py-2 pr-10 pl-3.5 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPassword((p) => !p)}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-cream-text3 hover:text-cream-text"
                      aria-label={showCurrentPassword ? 'Hide current password' : 'Show current password'}
                    >
                      {showCurrentPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="acc-new-pw" className="block text-xs font-bold text-cream-text">
                      New Password
                    </label>
                    <div className="relative mt-1">
                      <input
                        id="acc-new-pw"
                        type={showNewPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Min. 8 chars (A-Z, a-z, 0-9)"
                        className="brand-input w-full py-2 pr-10 pl-3.5 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((p) => !p)}
                        className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-cream-text3 hover:text-cream-text"
                        aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                      >
                        {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="acc-conf-pw" className="block text-xs font-bold text-cream-text">
                      Confirm New Password
                    </label>
                    <div className="relative mt-1">
                      <input
                        id="acc-conf-pw"
                        type={showConfirmPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Repeat new password"
                        className="brand-input w-full py-2 pr-10 pl-3.5 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((p) => !p)}
                        className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-cream-text3 hover:text-cream-text"
                        aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                      >
                        {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                </div>
                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={savingPassword}
                    className="brand-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap px-4 py-2 text-xs font-bold disabled:opacity-50"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-forest-600" aria-hidden="true" />
                    <span>{savingPassword ? 'Updating...' : 'Update Password'}</span>
                  </button>
                </div>
              </form>
            ) : (
              <p className="text-xs leading-relaxed text-cream-text2">
                You are signed in via an external provider ({providerLabel || 'Google'}). Use{' '}
                <strong>Email Reset Link</strong> above if you want to set a backup email/password credential.
              </p>
            )}

            {passwordStatus && (
              <p
                className={`text-xs font-semibold ${
                  passwordStatus.type === 'success' ? 'text-semantic-green-dark' : 'text-semantic-red-dark'
                }`}
                role="status"
              >
                {passwordStatus.message}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
