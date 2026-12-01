import { auth } from './firebase';
import type { AdminRole, AppNotification } from '../types/lumad';

export interface EmailTransportStatus {
  configured: boolean;
  provider: 'resend' | 'smtp' | 'none';
  from: string | null;
  serviceAccountConfigured: boolean;
}

export interface ProvisionUserInput {
  name: string;
  email: string;
  role: AdminRole;
  currentUnitId?: string;
  currentLessonId?: string;
}

export interface ProvisionUserResult {
  userId: string;
  email: string;
  name: string;
  role: AdminRole;
  mustChangePassword: boolean;
  tempPasswordExpiresAt: string;
  emailSent: boolean;
}

async function getBearerToken(): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required. Please sign in first.');
  }
  return currentUser.getIdToken();
}

export async function fetchEmailTransportStatus(): Promise<EmailTransportStatus> {
  const idToken = await getBearerToken();
  const res = await fetch('/api/email/status', {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  const data = (await res.json().catch(() => ({}))) as EmailTransportStatus & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Failed to fetch email transport status (${res.status}).`);
  }
  return data;
}

export async function adminProvisionUser(
  input: ProvisionUserInput
): Promise<ProvisionUserResult> {
  const idToken = await getBearerToken();
  const res = await fetch('/api/admin/users', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as ProvisionUserResult & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Failed to provision account (${res.status}).`);
  }
  return data;
}

export async function requestBrandedPasswordReset(email: string): Promise<{
  sent: boolean;
  deliveryMode: 'branded_email' | 'firebase_default';
  message?: string;
}> {
  const res = await fetch('/api/auth/request-password-reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    sent?: boolean;
    deliveryMode?: 'branded_email' | 'firebase_default';
    message?: string;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Failed to request password reset (${res.status}).`);
  }
  return {
    sent: Boolean(data.sent),
    deliveryMode: data.deliveryMode === 'branded_email' ? 'branded_email' : 'firebase_default',
    message: data.message,
  };
}

export async function requestBrandedEmailVerification(options?: {
  isNewSignup?: boolean;
}): Promise<{
  sent: boolean;
  deliveryMode: 'branded_email' | 'firebase_default';
  signupNotifiedByServer?: boolean;
}> {
  const idToken = await getBearerToken();
  const res = await fetch('/api/auth/send-verification', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(options?.isNewSignup ? { isNewSignup: true } : {}),
  });
  const data = (await res.json().catch(() => ({}))) as {
    sent?: boolean;
    deliveryMode?: 'branded_email' | 'firebase_default';
    signupNotifiedByServer?: boolean;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Failed to send verification email (${res.status}).`);
  }
  return {
    sent: Boolean(data.sent),
    deliveryMode: data.deliveryMode === 'branded_email' ? 'branded_email' : 'firebase_default',
    signupNotifiedByServer: Boolean(data.signupNotifiedByServer),
  };
}

export async function triggerCronNotifications(): Promise<{
  triggered: number;
  notifications: AppNotification[];
}> {
  const idToken = await getBearerToken();
  const res = await fetch('/api/cron/notifications', {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}` },
  });
  const data = (await res.json().catch(() => ({}))) as {
    triggered?: number;
    notifications?: AppNotification[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Failed to run scheduled notification check (${res.status}).`);
  }
  return {
    triggered: Number(data.triggered ?? 0),
    notifications: Array.isArray(data.notifications) ? data.notifications : [],
  };
}

export async function completeFirstLoginServer(options?: {
  verifyOnly?: boolean;
  fromPasswordReset?: boolean;
  syncIfReset?: boolean;
}): Promise<{ persistedByServer: boolean; syncedFromReset?: boolean }> {
  const idToken = await getBearerToken();
  const res = await fetch('/api/auth/complete-first-login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(options ?? {}),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    persistedByServer?: boolean;
    syncedFromReset?: boolean;
    code?: string;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Failed to complete first-login activation (${res.status}).`);
  }
  return {
    persistedByServer: Boolean(data.persistedByServer),
    syncedFromReset: Boolean(data.syncedFromReset),
  };
}

export async function deleteAuthUserServer(uid: string): Promise<{
  authDeleted: boolean;
  userNotFoundInAuth?: boolean;
  reason?: string;
}> {
  const idToken = await getBearerToken();
  const res = await fetch(`/api/admin/users/${encodeURIComponent(uid)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${idToken}` },
  });
  const data = (await res.json().catch(() => ({}))) as {
    authDeleted?: boolean;
    userNotFoundInAuth?: boolean;
    reason?: string;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Failed to remove Firebase Auth user (${res.status}).`);
  }
  return {
    authDeleted: Boolean(data.authDeleted),
    userNotFoundInAuth: Boolean(data.userNotFoundInAuth),
    reason: data.reason,
  };
}

export function subscribeNotificationStream(
  onNotifications: (items: AppNotification[]) => void,
  onStatusChange?: (connected: boolean) => void
): () => void {
  const controller = new AbortController();
  let stopped = false;
  let retryTimer: number | null = null;

  const connect = async () => {
    if (stopped || !auth.currentUser) return;
    try {
      const idToken = await auth.currentUser.getIdToken();
      const res = await fetch('/api/notifications/stream', {
        headers: {
          Authorization: `Bearer ${idToken}`,
          Accept: 'text/event-stream',
        },
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        onStatusChange?.(false);
        return;
      }

      onStatusChange?.(true);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!stopped) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';

        for (const rawEvent of events) {
          const dataLines = rawEvent
            .split('\n')
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).trim());
          if (dataLines.length === 0) continue;
          try {
            const parsed = JSON.parse(dataLines.join('\n')) as
              | { type: 'snapshot'; notifications: AppNotification[] }
              | { type: 'notification'; notification: AppNotification };
            if (parsed.type === 'snapshot' && Array.isArray(parsed.notifications)) {
              onNotifications(parsed.notifications);
            } else if (parsed.type === 'notification' && parsed.notification) {
              onNotifications([parsed.notification]);
            }
          } catch {
            // Ignore malformed SSE event chunks
          }
        }
      }
    } catch {
      onStatusChange?.(false);
    }

    if (!stopped) {
      retryTimer = window.setTimeout(() => {
        void connect();
      }, 10_000);
    }
  };

  void connect();

  return () => {
    stopped = true;
    controller.abort();
    if (retryTimer !== null) {
      window.clearTimeout(retryTimer);
    }
    onStatusChange?.(false);
  };
}
