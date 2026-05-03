import { initializeApp } from 'firebase/app';
import { 
  getAuth, 
  onAuthStateChanged, 
  signInWithPopup, 
  GoogleAuthProvider,
  signOut,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  User as FirebaseUser
} from 'firebase/auth';
import { 
  getFirestore, 
  doc, 
  getDoc, 
  setDoc, 
  updateDoc,
  collection,
  query,
  where,
  onSnapshot,
  getDocs,
  addDoc,
  serverTimestamp,
  getDocFromServer,
  type Timestamp
} from 'firebase/firestore';
import firebaseConfig from '@/firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

// Validate Connection to Firestore
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    console.log("Firestore connection established.");
  } catch (error: any) {
    if(error?.message?.includes('the client is offline')) {
      console.error("Please check your Firebase configuration. The client is offline.");
    } else {
      console.error("Firestore connection error:", error);
    }
  }
}
testConnection();

const provider = new GoogleAuthProvider();

export const signIn = () => signInWithPopup(auth, provider);
export const logOut = async () => {
  if (auth.currentUser) {
    try {
      await logActivity(auth.currentUser.uid, auth.currentUser.displayName || 'Agent', 'logout');
    } catch (e) {
      console.error("Logout logging failed", e);
    }
  }
  return signOut(auth);
};

export const signInDemo = async (role: 'admin' | 'marketer') => {
  const email = role === 'admin' ? 'admin.demo@marketmap.pro' : 'marketer.demo@marketmap.pro';
  const password = 'demoPassword123';
  return signInWithEmailAndPassword(auth, email, password);
};

export const signInEmail = (email: string, password: string) => 
  signInWithEmailAndPassword(auth, email, password);

export const signUpEmail = (email: string, password: string) => 
  createUserWithEmailAndPassword(auth, email, password);

export const logActivity = async (userId: string, userName: string, type: string, metadata?: any) => {
  try {
    // Sanitize metadata to remove undefined values which Firestore doesn't support
    const sanitizedMetadata: Record<string, any> = {};
    if (metadata && typeof metadata === 'object') {
      Object.keys(metadata).forEach(key => {
        if (metadata[key] !== undefined) {
          sanitizedMetadata[key] = metadata[key];
        }
      });
    }

    await addDoc(collection(db, 'logs'), {
      userId,
      userName,
      type,
      timestamp: serverTimestamp(),
      metadata: sanitizedMetadata
    });
  } catch (err) {
    console.error("Failed to log activity:", err);
  }
};

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
  }
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
