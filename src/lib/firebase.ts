import { initializeApp } from 'firebase/app';
import { getAnalytics, isSupported, type Analytics } from 'firebase/analytics';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';

const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY?.trim() || 'AIzaSyAEoX3tPYhWij_6g6p8BbfBwlY8fa0DwNk',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN?.trim() || 'lumad-lingua.firebaseapp.com',
  projectId: env.VITE_FIREBASE_PROJECT_ID?.trim() || 'lumad-lingua',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET?.trim() || 'lumad-lingua.firebasestorage.app',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || '840659847924',
  appId: env.VITE_FIREBASE_APP_ID?.trim() || '1:840659847924:web:0af933d15d677009796ca1',
  measurementId: env.VITE_FIREBASE_MEASUREMENT_ID?.trim() || 'G-JN3PLZE40E',
};

export const app = initializeApp(firebaseConfig);

function createFirestoreDb(): Firestore {
  try {
    // Enable persistent IndexedDB cache across tabs + HTTP long-polling to cut redundant server reads on reload
    return initializeFirestore(app, {
      experimentalForceLongPolling: true,
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch {
    try {
      return initializeFirestore(app, {
        experimentalForceLongPolling: true,
      });
    } catch {
      return getFirestore(app);
    }
  }
}

export const db = createFirestoreDb();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export let analytics: Analytics | null = null;
if (typeof window !== 'undefined') {
  isSupported()
    .then((supported) => {
      if (supported) {
        analytics = getAnalytics(app);
      }
    })
    .catch(() => {
      analytics = null;
    });
}

export async function testFirestoreConnection(): Promise<boolean> {
  try {
    const ref = doc(db, 'system_config', 'app_settings');
    await Promise.race([
      getDocFromServer(ref),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000)),
    ]);
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firestore connection check: client is currently offline.');
    }
    return false;
  }
}
