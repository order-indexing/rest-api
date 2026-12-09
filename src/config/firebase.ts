import { initializeApp, cert, getApps } from 'firebase-admin/app';
import dotenv from 'dotenv';

dotenv.config();

// Attempt to load from environment variables
const projectId = process.env.FIREBASE_PROJECT_ID;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
let privateKey = process.env.FIREBASE_PRIVATE_KEY;

// Handle formatted private key from environment variables (replace \\n with \n)
// Also strip leading/trailing quotes that might be added by some platforms
if (privateKey) {
  privateKey = privateKey.replace(/^"|"$/g, '').replace(/\\n/g, '\n');
}

if (!getApps().length) {
  if (projectId && clientEmail && privateKey) {
    try {
      initializeApp({
        credential: cert({
          projectId,
          clientEmail,
          privateKey,
        }),
      });
      // eslint-disable-next-line no-console
      console.log('Firebase Admin SDK initialized successfully.');
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('Failed to initialize Firebase Admin SDK:', error);
    }
  } else {
    // eslint-disable-next-line no-console
    console.warn(
      'Firebase Admin credentials not fully provided in environment variables. ' +
        'Push notifications may not work correctly.',
    );
  }
}
