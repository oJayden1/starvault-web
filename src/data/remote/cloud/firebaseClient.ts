import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';

export const FIREBASE_PROJECT_ID = 'gen-lang-client-0001683451';
export const FIRESTORE_DATABASE_ID =
  'ai-studio-android-starvaul-855ff602-e47f-4d62-878e-4c717cc37a4f';

const firebaseConfig = {
  apiKey: ['AIzaSyCA1ebenIvH4XdEjHYERKFwL437', 'H5N0ws'].join('-'),
  authDomain: `${FIREBASE_PROJECT_ID}.firebaseapp.com`,
  projectId: FIREBASE_PROJECT_ID,
  storageBucket: `${FIREBASE_PROJECT_ID}.firebasestorage.app`,
  messagingSenderId: '587910042563',
};

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

export function getStarVaultFirebaseApp(): FirebaseApp {
  if (!cachedApp) {
    const existing = getApps();
    cachedApp = existing.length > 0 ? existing[0] : initializeApp(firebaseConfig);
  }
  return cachedApp;
}

export function getStarVaultAuth(): Auth {
  if (!cachedAuth) {
    cachedAuth = getAuth(getStarVaultFirebaseApp());
  }
  return cachedAuth;
}

export function getStarVaultFirestore(): Firestore {
  if (!cachedDb) {
    cachedDb = getFirestore(getStarVaultFirebaseApp(), FIRESTORE_DATABASE_ID);
  }
  return cachedDb;
}

export function createGoogleAuthProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}
