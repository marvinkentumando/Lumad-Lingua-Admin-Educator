import { initializeApp } from 'firebase/app';
import { getAnalytics, isSupported, type Analytics } from 'firebase/analytics';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDoc, getFirestore } from 'firebase/firestore';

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
export const db = getFirestore(app);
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

export async function testFirestoreConnection(): Promise<void> {
  try {
    const ref = doc(db, 'system_config', 'app_settings');
    await Promise.race([
      getDoc(ref),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000)),
    ]);
  } catch {
    // Gracefully handle offline mode or connection latency in sandbox/preview environments
  }
}
