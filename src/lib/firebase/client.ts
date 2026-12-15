"use client";

import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import { getAuth, connectAuthEmulator, type Auth } from "firebase/auth";
import { initializeFirestore, getFirestore, connectFirestoreEmulator, type Firestore } from "firebase/firestore";
import { getStorage, connectStorageEmulator, type FirebaseStorage } from "firebase/storage";
import { firebaseConfig, useEmulator, missingFirebaseConfig, emulatorPorts } from "./config";

interface Clients {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  storage: FirebaseStorage;
}

let clients: Clients | null = null;

export class FirebaseNotConfiguredError extends Error {
  constructor(public missing: string[]) {
    super(`Firebase 설정이 없습니다: ${missing.join(", ")}`);
  }
}

/** 브라우저 전용 Firebase 클라이언트(싱글턴). 설정이 없으면 예외를 던진다. */
export function firebase(): Clients {
  if (clients) return clients;
  const missing = missingFirebaseConfig();
  if (missing.length) throw new FirebaseNotConfiguredError(missing);

  const config = useEmulator
    ? {
        ...firebaseConfig,
        apiKey: firebaseConfig.apiKey || "demo-api-key",
        authDomain: firebaseConfig.authDomain || `${firebaseConfig.projectId}.firebaseapp.com`,
        storageBucket: firebaseConfig.storageBucket || `${firebaseConfig.projectId}.appspot.com`,
      }
    : firebaseConfig;

  const existing = getApps()[0];
  const app = existing ?? initializeApp(config);
  const auth = getAuth(app);
  let db: Firestore;
  try {
    db = initializeFirestore(app, { ignoreUndefinedProperties: true });
  } catch {
    db = getFirestore(app);
  }
  const storage = getStorage(app);

  if (useEmulator && !existing) {
    const host = process.env.NEXT_PUBLIC_FIREBASE_EMULATOR_HOST || "127.0.0.1";
    connectAuthEmulator(auth, `http://${host}:${emulatorPorts.auth}`, { disableWarnings: true });
    connectFirestoreEmulator(db, host, emulatorPorts.firestore);
    connectStorageEmulator(storage, host, emulatorPorts.storage);
  }

  clients = { app, auth, db, storage };
  return clients;
}
