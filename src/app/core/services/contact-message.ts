import { getApps, initializeApp } from 'firebase/app';
import { addDoc, collection, getFirestore, serverTimestamp } from 'firebase/firestore/lite';
import { FIREBASE_CONFIG } from '../firebase-config';
import { enableAppCheck } from '../app-check';

export interface ContactMessageInput {
  name: string;
  email: string;
  subject: string;
  message: string;
}

/**
 * Saves a contact-form message to Firestore (collection `contactMessages`), where admins read it on
 * the blog admin page. Loaded only when someone sends the form, and uses the small "lite" Firestore
 * client in its own app instance so it doesn't pull in the blog's Firebase bundle.
 * Firestore rules allow anyone to create a valid message and only admins to read it.
 */
export async function sendContactMessage(input: ContactMessageInput): Promise<void> {
  const appName = 'contact';
  let app = getApps().find((a) => a.name === appName);
  if (!app) {
    app = initializeApp(FIREBASE_CONFIG, appName);
    enableAppCheck(app);
  }
  const db = getFirestore(app, FIREBASE_CONFIG.firestoreDatabaseId);
  await addDoc(collection(db, 'contactMessages'), {
    name: input.name.trim().slice(0, 100),
    email: input.email.trim().slice(0, 200),
    subject: input.subject.trim().slice(0, 200),
    message: input.message.trim().slice(0, 5000),
    createdAt: serverTimestamp(),
    read: false
  });
}
