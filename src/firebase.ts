/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { initializeApp } from 'firebase/app';
import { initializeFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: "AIzaSyCTMV-eFwSXx1Dvb2AvE0pfJ5_79ghrL3k",
  authDomain: "gen-lang-client-0472542258.firebaseapp.com",
  projectId: "gen-lang-client-0472542258",
  storageBucket: "gen-lang-client-0472542258.firebasestorage.app",
  messagingSenderId: "984725676451",
  appId: "1:984725676451:web:a0b115982c9761a6f5fa16"
};

const app = initializeApp(firebaseConfig);

// Initialize Firestore with specific database ID and enable long polling for reliable connectivity in sandbox
export const db = initializeFirestore(app, {
  experimentalForceLongPolling: true,
}, "ai-studio-8755ae62-2d03-40c8-845e-bd42bd0b2406");
