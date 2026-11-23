import { initializeApp } from 'firebase/app';
import { getAnalytics, isSupported, type Analytics } from 'firebase/analytics';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';

export const firebaseConfig = {
  apiKey: 'AIzaSyAEoX3tPYhWij_6g6p8BbfBwlY8fa0DwNk',
  authDomain: 'lumad-lingua.firebaseapp.com',
  projectId: 'lumad-lingua',
  storageBucket: 'lumad-lingua.firebasestorage.app',
  messagingSenderId: '840659847924',
  appId: '1:840659847924:web:0af933d15d677009796ca1',
  measurementId: 'G-JN3PLZE40E',
};

export const app = initializeApp(firebaseConfig);

function createFirestoreDb(): Firestore {
  try {
    // Force HTTP long-polling so proxy/iframe/browser environments don't stall on WebChannel streaming
    return initializeFirestore(app, {
      experimentalForceLongPolling: true,
    });
  } catch {
    return getFirestore(app);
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
