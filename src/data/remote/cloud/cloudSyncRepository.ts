import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  setDoc,
  updateDoc,
  writeBatch,
  type DocumentData,
  type DocumentSnapshot,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import type { CollectionFolder, StarredRepo, VaultPreferences } from '../../model/models';
import {
  type CloudBundle,
  type CloudCollectionDoc,
  CloudPayloadMapper,
  type CloudPreferencesDoc,
  type CloudRepoMetaDoc,
  type CloudUserIdentity,
} from './cloudModels';
import {
  createGoogleAuthProvider,
  getStarVaultAuth,
  getStarVaultFirestore,
} from './firebaseClient';

function toStringOrEmpty(val: unknown): string {
  return typeof val === 'string' ? val : '';
}

function toNullableString(val: unknown): string | null {
  return typeof val === 'string' && val.length > 0 ? val : null;
}

function toStringArray(val: unknown): string[] {
  return Array.isArray(val) ? val.filter((x): x is string => typeof x === 'string') : [];
}

function toNonNegInt(val: unknown, fallback = 0): number {
  return typeof val === 'number' && Number.isFinite(val) ? Math.max(0, Math.trunc(val)) : fallback;
}

function toBool(val: unknown, fallback = false): boolean {
  return typeof val === 'boolean' ? val : fallback;
}

function extractFirebaseErrorCode(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return '';
}

function mapFirebaseAuthError(err: unknown): string {
  const code = extractFirebaseErrorCode(err);
  switch (code) {
    case 'auth/unauthorized-domain': {
      const host =
        typeof window !== 'undefined' ? window.location.hostname : 'this domain';
      return `Add "${host}" to Firebase Console → Authentication → Settings → Authorized domains to enable Google Sign-In.`;
    }
    case 'auth/popup-blocked':
      return 'Browser blocked the sign-in popup — redirecting instead or allow popups for this site.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google Sign-In was cancelled.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Google Sign-In. Check your connection.';
    default:
      return err instanceof Error ? err.message : 'Google Sign-In failed.';
  }
}

function mapPreferencesDoc(
  snap: DocumentSnapshot<DocumentData>,
): CloudPreferencesDoc | null {
  if (!snap.exists()) return null;
  const d = snap.data() ?? {};
  return {
    id: snap.id,
    userId: toStringOrEmpty(d.userId),
    githubPat: toStringOrEmpty(d.githubPat),
    aiProvider: toStringOrEmpty(d.aiProvider) || 'GEMINI',
    aiApiKey: toStringOrEmpty(d.aiApiKey),
    aiModelId: toStringOrEmpty(d.aiModelId),
    customBaseUrl: toStringOrEmpty(d.customBaseUrl),
    keepUnstarredWithNotes: toBool(d.keepUnstarredWithNotes, false),
    autoSyncEnabled: toBool(d.autoSyncEnabled, true),
    prefsUpdatedAtMillis: toNonNegInt(d.prefsUpdatedAtMillis, 0),
  };
}

function mapCollectionDoc(snap: DocumentSnapshot<DocumentData>): CloudCollectionDoc {
  const d = snap.data() ?? {};
  return {
    id: snap.id,
    userId: toStringOrEmpty(d.userId),
    name: toStringOrEmpty(d.name),
    iconName: toStringOrEmpty(d.iconName) || 'folder',
    deleted: toBool(d.deleted, false),
    clientUpdatedAtMillis: toNonNegInt(d.clientUpdatedAtMillis, 0),
  };
}

function mapRepoMetaDoc(snap: DocumentSnapshot<DocumentData>): CloudRepoMetaDoc {
  const d = snap.data() ?? {};
  return {
    id: snap.id,
    userId: toStringOrEmpty(d.userId),
    collectionId: toNullableString(d.collectionId),
    aiSummary: toNullableString(d.aiSummary),
    aiTags: toStringArray(d.aiTags),
    customTags: toStringArray(d.customTags),
    personalNote: toStringOrEmpty(d.personalNote),
    aiAnalyzed: toBool(d.aiAnalyzed, false),
    clientUpdatedAtMillis: toNonNegInt(d.clientUpdatedAtMillis, 0),
  };
}

export class CloudSyncRepository {
  private readonly db: Firestore;
  private readonly auth: Auth;

  constructor(db?: Firestore, auth?: Auth) {
    this.db = db ?? getStarVaultFirestore();
    this.auth = auth ?? getStarVaultAuth();
  }

  static createOrNull(): CloudSyncRepository | null {
    try {
      return new CloudSyncRepository();
    } catch {
      return null;
    }
  }

  onAuthStateChange(cb: (user: CloudUserIdentity | null) => void): Unsubscribe {
    return onAuthStateChanged(this.auth, (firebaseUser: User | null) => {
      if (!firebaseUser || !firebaseUser.uid) {
        cb(null);
      } else {
        cb({
          uid: firebaseUser.uid,
          displayName: firebaseUser.displayName,
          email: firebaseUser.email,
        });
      }
    });
  }

  currentUserIdentity(): CloudUserIdentity | null {
    const user = this.auth.currentUser;
    if (!user || !user.uid) return null;
    return {
      uid: user.uid,
      displayName: user.displayName,
      email: user.email,
    };
  }

  async consumeRedirectResult(): Promise<CloudUserIdentity | null> {
    try {
      const cred = await getRedirectResult(this.auth);
      const user = cred?.user;
      if (!user || !user.uid) return null;
      return {
        uid: user.uid,
        displayName: user.displayName,
        email: user.email,
      };
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err));
    }
  }

  async signInWithGoogle(): Promise<CloudUserIdentity | null> {
    const provider = createGoogleAuthProvider();
    try {
      const cred = await signInWithPopup(this.auth, provider);
      const user = cred.user;
      if (!user || !user.uid) {
        throw new Error('Google Sign-In did not return a valid user.');
      }
      return {
        uid: user.uid,
        displayName: user.displayName,
        email: user.email,
      };
    } catch (err) {
      const code = extractFirebaseErrorCode(err);
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        await signInWithRedirect(this.auth, provider);
        return null;
      }
      throw new Error(mapFirebaseAuthError(err));
    }
  }

  async signOutFromGoogle(): Promise<void> {
    await signOut(this.auth);
  }

  private requireUserId(expectedUserId?: string): string {
    const uid = this.auth.currentUser?.uid;
    if (!uid) {
      throw new Error('User must be signed in with Google before accessing cloud sync.');
    }
    if (expectedUserId && uid !== expectedUserId) {
      throw new Error('Signed-in user changed; refusing cross-user operation.');
    }
    return uid;
  }

  private preferencesDocRef(uid: string) {
    return doc(this.db, 'users', uid, 'private', 'preferences');
  }

  private collectionsColRef(uid: string) {
    return collection(this.db, 'users', uid, 'collections');
  }

  private repoMetaColRef(uid: string) {
    return collection(this.db, 'users', uid, 'repoMeta');
  }

  observePreferences(
    userId: string,
    onNext: (doc: CloudPreferencesDoc | null) => void,
    onError: (err: Error) => void,
  ): Unsubscribe {
    const uid = this.requireUserId(userId);
    return onSnapshot(
      this.preferencesDocRef(uid),
      (snap) => onNext(mapPreferencesDoc(snap)),
      (err) => onError(err),
    );
  }

  observeCollections(
    userId: string,
    onNext: (docs: CloudCollectionDoc[]) => void,
    onError: (err: Error) => void,
  ): Unsubscribe {
    const uid = this.requireUserId(userId);
    return onSnapshot(
      this.collectionsColRef(uid),
      (snap) => onNext(snap.docs.map(mapCollectionDoc)),
      (err) => onError(err),
    );
  }

  observeRepoMeta(
    userId: string,
    onNext: (docs: CloudRepoMetaDoc[]) => void,
    onError: (err: Error) => void,
  ): Unsubscribe {
    const uid = this.requireUserId(userId);
    return onSnapshot(
      this.repoMetaColRef(uid),
      (snap) => onNext(snap.docs.map(mapRepoMetaDoc)),
      (err) => onError(err),
    );
  }

  async fetchCloudBundle(userId: string): Promise<CloudBundle> {
    const uid = this.requireUserId(userId);
    const [prefsSnap, colsSnap, metaSnap] = await Promise.all([
      getDoc(this.preferencesDocRef(uid)),
      getDocs(this.collectionsColRef(uid)),
      getDocs(this.repoMetaColRef(uid)),
    ]);

    return {
      preferences: mapPreferencesDoc(prefsSnap),
      collections: colsSnap.docs.map(mapCollectionDoc),
      repoMeta: metaSnap.docs.map(mapRepoMetaDoc),
    };
  }

  async upsertPreferences(
    userId: string,
    prefs: VaultPreferences,
    knownRemoteExists?: boolean,
  ): Promise<void> {
    const uid = this.requireUserId(userId);
    const ref = this.preferencesDocRef(uid);
    const exists = knownRemoteExists ?? (await getDoc(ref)).exists();
    if (exists) {
      await updateDoc(ref, CloudPayloadMapper.preferencesUpdateMap(prefs));
    } else {
      await setDoc(ref, CloudPayloadMapper.preferencesCreateMap(uid, prefs));
    }
  }

  async upsertCollection(
    userId: string,
    folder: CollectionFolder,
    deleted = false,
    deletedAtMillis = folder.updatedAtMillis,
    knownRemoteExists?: boolean,
  ): Promise<void> {
    const uid = this.requireUserId(userId);
    if (!CloudPayloadMapper.isValidFirestoreId(folder.id)) {
      throw new Error(`Invalid collection folder ID: ${folder.id}`);
    }
    const ref = doc(this.collectionsColRef(uid), folder.id);
    const exists = knownRemoteExists ?? (await getDoc(ref)).exists();
    const clientTs = deleted ? deletedAtMillis : folder.updatedAtMillis;
    if (exists) {
      await updateDoc(
        ref,
        CloudPayloadMapper.collectionUpdateMap(
          folder.name,
          folder.iconName,
          deleted,
          clientTs,
        ),
      );
    } else {
      await setDoc(
        ref,
        CloudPayloadMapper.collectionCreateMap(
          uid,
          folder.name,
          folder.iconName,
          deleted,
          clientTs,
        ),
      );
    }
  }

  async upsertRepoMeta(
    userId: string,
    repo: StarredRepo,
    knownRemoteExists?: boolean,
  ): Promise<void> {
    const uid = this.requireUserId(userId);
    const docId = String(repo.id);
    if (!CloudPayloadMapper.isValidFirestoreId(docId)) {
      throw new Error(`Invalid repo ID: ${docId}`);
    }
    const ref = doc(this.repoMetaColRef(uid), docId);
    const exists = knownRemoteExists ?? (await getDoc(ref)).exists();
    if (exists) {
      await updateDoc(ref, CloudPayloadMapper.repoMetaUpdateMap(repo));
    } else {
      await setDoc(ref, CloudPayloadMapper.repoMetaCreateMap(uid, repo));
    }
  }

  async pushCollectionsBatch(
    userId: string,
    activeFolders: readonly CollectionFolder[],
    deletedTombstones: Record<string, number>,
    existingRemoteColIds: Set<string>,
  ): Promise<void> {
    const uid = this.requireUserId(userId);

    type PendingOp =
      | { kind: 'active'; folder: CollectionFolder }
      | { kind: 'tombstone'; id: string; deletedAtMillis: number };

    const ops: PendingOp[] = [];
    for (const folder of activeFolders) {
      if (CloudPayloadMapper.isValidFirestoreId(folder.id)) {
        ops.push({ kind: 'active', folder });
      }
    }
    for (const [id, ts] of Object.entries(deletedTombstones)) {
      if (CloudPayloadMapper.isValidFirestoreId(id)) {
        ops.push({ kind: 'tombstone', id, deletedAtMillis: ts });
      }
    }

    for (let i = 0; i < ops.length; i += 400) {
      const chunk = ops.slice(i, i + 400);
      const batch = writeBatch(this.db);
      for (const op of chunk) {
        if (op.kind === 'active') {
          const ref = doc(this.collectionsColRef(uid), op.folder.id);
          if (existingRemoteColIds.has(op.folder.id)) {
            batch.update(
              ref,
              CloudPayloadMapper.collectionUpdateMap(
                op.folder.name,
                op.folder.iconName,
                false,
                op.folder.updatedAtMillis,
              ),
            );
          } else {
            batch.set(
              ref,
              CloudPayloadMapper.collectionCreateMap(
                uid,
                op.folder.name,
                op.folder.iconName,
                false,
                op.folder.updatedAtMillis,
              ),
            );
          }
        } else {
          const ref = doc(this.collectionsColRef(uid), op.id);
          if (existingRemoteColIds.has(op.id)) {
            batch.update(
              ref,
              CloudPayloadMapper.collectionUpdateMap(
                'Deleted Folder',
                'folder',
                true,
                op.deletedAtMillis,
              ),
            );
          } else {
            batch.set(
              ref,
              CloudPayloadMapper.collectionCreateMap(
                uid,
                'Deleted Folder',
                'folder',
                true,
                op.deletedAtMillis,
              ),
            );
          }
        }
      }
      await batch.commit();
    }
  }

  async pushRepoMetaBatch(
    userId: string,
    repos: readonly StarredRepo[],
    existingRemoteRepoIds: Set<string>,
  ): Promise<void> {
    const uid = this.requireUserId(userId);
    const valid = repos.filter((r) =>
      CloudPayloadMapper.isValidFirestoreId(String(r.id)),
    );

    for (let i = 0; i < valid.length; i += 400) {
      const chunk = valid.slice(i, i + 400);
      const batch = writeBatch(this.db);
      for (const repo of chunk) {
        const docId = String(repo.id);
        const ref = doc(this.repoMetaColRef(uid), docId);
        if (existingRemoteRepoIds.has(docId)) {
          batch.update(ref, CloudPayloadMapper.repoMetaUpdateMap(repo));
        } else {
          batch.set(ref, CloudPayloadMapper.repoMetaCreateMap(uid, repo));
        }
      }
      await batch.commit();
    }
  }
}
