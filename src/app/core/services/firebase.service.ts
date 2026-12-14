import { Injectable } from '@angular/core';
import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  Auth,
  User,
  signInWithPopup,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from 'firebase/auth';
import {
  getFirestore,
  Firestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  getDocFromServer,
  writeBatch
} from 'firebase/firestore';
import {
  getStorage,
  FirebaseStorage,
  ref,
  uploadBytesResumable,
  getDownloadURL,
  UploadTaskSnapshot
} from 'firebase/storage';
import { BehaviorSubject, Observable } from 'rxjs';
import { BlogPost, UserProfile, ArticleComment, ArticleVote, ContactMessage } from '../models/blog.model';
import { BASELINE_POSTS } from '../models/baseline-posts';
import { FIREBASE_CONFIG } from '../firebase-config';
import { enableAppCheck } from '../app-check';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

@Injectable({
  providedIn: 'root'
})
export class FirebaseService {
  private app: FirebaseApp;
  public auth: Auth;
  public db: Firestore;
  private storage: FirebaseStorage;

  private currentUserSubject = new BehaviorSubject<User | null>(null);
  public currentUser$: Observable<User | null> = this.currentUserSubject.asObservable();

  private activeTenantSubject = new BehaviorSubject<string>('default');
  public activeTenant$: Observable<string> = this.activeTenantSubject.asObservable();

  private userProfileSubject = new BehaviorSubject<UserProfile | null>(null);
  public userProfile$: Observable<UserProfile | null> = this.userProfileSubject.asObservable();

  private localVotesCache = new Map<string, 1 | -1 | 0>();
  private localPostScores = new Map<string, { upvotes: number; downvotes: number; score: number }>();
  private localCommentsCache = new Map<string, ArticleComment[]>();

  constructor() {
    this.app = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
    enableAppCheck(this.app);
    this.auth = getAuth(this.app);
    // Initialize Firestore with custom databaseId if configured
    this.db = FIREBASE_CONFIG.firestoreDatabaseId
      ? getFirestore(this.app, FIREBASE_CONFIG.firestoreDatabaseId)
      : getFirestore(this.app);

    // Initialize Firebase Storage
    this.storage = getStorage(this.app);

    onAuthStateChanged(this.auth, async (user) => {
      // Load the profile first: admin status comes from it (role == 'admin'), so it must be
      // known before anything reacts to the new user
      if (user) {
        try {
          this.userProfileSubject.next(await this.syncUserProfile(user));
        } catch (err) {
          console.warn('Could not sync user profile on auth change:', err);
          this.userProfileSubject.next(null);
        }
      } else {
        this.userProfileSubject.next(null);
      }
      this.currentUserSubject.next(user);
    });

    this.testConnection();
  }

  public get currentUser(): User | null {
    return this.currentUserSubject.value;
  }

  public get userProfile(): UserProfile | null {
    return this.userProfileSubject.value;
  }

  /**
   * Administrators are users whose profile has role 'admin' (same check as the Firestore rules).
   * Only an administrator can change a role, so no email addresses need to live in the code.
   */
  public isAdmin(user?: User | null): boolean {
    const u = user || this.currentUser;
    const profile = this.userProfileSubject.value;
    return !!u && !!profile && profile.uid === u.uid && profile.role === 'admin';
  }

  public isApprovedAuthor(): boolean {
    if (this.isAdmin()) return true;
    const profile = this.userProfileSubject.value;
    // Must match the Firestore rule: only profiles an administrator approved can write
    return !!this.currentUser && profile?.uid === this.currentUser.uid && profile.approved === true;
  }

  /**
   * Re-fetch the signed-in user's profile so a newly granted approval takes effect without a page reload.
   */
  public async refreshUserProfile(): Promise<UserProfile | null> {
    const user = this.currentUser;
    if (!user) return null;
    const profile = await this.syncUserProfile(user);
    this.userProfileSubject.next(profile);
    return profile;
  }

  public async syncUserProfile(user: User): Promise<UserProfile> {
    const path = `users/${user.uid}`;
    try {
      const userDocRef = doc(this.db, 'users', user.uid);
      const snap = await getDoc(userDocRef);
      if (!snap.exists()) {
        const newProfile: UserProfile = {
          uid: user.uid,
          email: user.email || '',
          displayName: user.displayName || user.email?.split('@')[0] || 'Author',
          photoURL: user.photoURL || '',
          role: 'author',
          status: 'pending',
          approved: false,
          createdAt: new Date().toISOString()
        };
        await setDoc(userDocRef, newProfile);
        return newProfile;
      } else {
        return snap.data() as UserProfile;
      }
    } catch (err) {
      console.warn('Profile sync error in Firestore:', err);
      // Fallback in-memory profile (no admin rights without a saved admin profile)
      return {
        uid: user.uid,
        email: user.email || '',
        displayName: user.displayName || user.email?.split('@')[0] || 'Author',
        photoURL: user.photoURL || '',
        role: 'author',
        status: 'pending',
        approved: false,
        createdAt: new Date().toISOString()
      };
    }
  }

  public async getAllUsers(): Promise<UserProfile[]> {
    if (!this.isAdmin()) {
      return [];
    }
    const path = 'users';
    try {
      const snap = await getDocs(collection(this.db, 'users'));
      const list: UserProfile[] = [];
      snap.forEach((d) => {
        list.push(d.data() as UserProfile);
      });
      list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      return list;
    } catch (error) {
      console.error('Failed to get users:', error);
      return [];
    }
  }

  public async setUserApproval(uid: string, approved: boolean): Promise<void> {
    if (!this.isAdmin()) {
      throw new Error('Only the administrator can approve new authors.');
    }
    const path = `users/${uid}`;
    try {
      const userRef = doc(this.db, 'users', uid);
      const status = approved ? 'approved' : 'rejected';
      await updateDoc(userRef, {
        approved,
        status,
        approvedAt: approved ? new Date().toISOString() : null,
        approvedBy: this.currentUser?.uid || 'admin'
      });
    } catch (error) {
      this.handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  public async setUserRole(uid: string, role: 'admin' | 'author'): Promise<void> {
    if (!this.isAdmin()) throw new Error('Only an administrator can change roles.');
    try {
      await updateDoc(doc(this.db, 'users', uid), {
        role,
        ...(role === 'admin' ? { approved: true, status: 'approved' } : {})
      });
    } catch (error) {
      this.handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
    }
  }

  // --- Contact-form messages (admins only) ---

  public async getContactMessages(): Promise<ContactMessage[]> {
    if (!this.isAdmin()) return [];
    const snap = await getDocs(query(collection(this.db, 'contactMessages'), orderBy('createdAt', 'desc')));
    return snap.docs.map((d) => {
      const data: any = d.data();
      const created = data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : String(data.createdAt || '');
      return { id: d.id, name: data.name, email: data.email, subject: data.subject, message: data.message, createdAt: created, read: !!data.read };
    });
  }

  public async setContactMessageRead(id: string, read: boolean): Promise<void> {
    if (!this.isAdmin()) throw new Error('Only the administrator can manage messages.');
    try {
      await updateDoc(doc(this.db, 'contactMessages', id), { read });
    } catch (error) {
      this.handleFirestoreError(error, OperationType.UPDATE, `contactMessages/${id}`);
    }
  }

  public async deleteContactMessage(id: string): Promise<void> {
    if (!this.isAdmin()) throw new Error('Only the administrator can manage messages.');
    try {
      await deleteDoc(doc(this.db, 'contactMessages', id));
    } catch (error) {
      this.handleFirestoreError(error, OperationType.DELETE, `contactMessages/${id}`);
    }
  }

  public get activeTenant(): string {
    return this.activeTenantSubject.value;
  }

  public setActiveTenant(tenantId: string): void {
    this.activeTenantSubject.next(tenantId.trim() || 'default');
  }

  // --- Firebase Storage & Image Optimization ---

  public async uploadPostImage(file: File, onProgress?: (percent: number) => void): Promise<string> {
    const user = this.currentUser;
    if (!user) {
      throw new Error('Authentication required to upload post images.');
    }

    if (!file.type.startsWith('image/')) {
      throw new Error('Selected file must be an image (PNG, JPEG, WebP, GIF, SVG).');
    }

    // 1. Immediately create a fast, compressed Data URL (< 150KB, max 1200px)
    if (onProgress) onProgress(35);
    const compressedDataUrl = await this.compressImage(file);
    if (onProgress) onProgress(65);

    // 2. Race Firebase Storage upload with a 3.5-second timeout
    try {
      const storageUrl = await Promise.race([
        this.uploadToStorage(file, user.uid, onProgress),
        new Promise<string>((_, reject) =>
          setTimeout(() => reject(new Error('Storage timeout - fallback to compressed image')), 3500)
        )
      ]);
      if (onProgress) onProgress(100);
      return storageUrl;
    } catch (storageErr) {
      console.warn('Storage upload bypassed or timed out, using compressed inline image:', storageErr);
      if (onProgress) onProgress(100);
      return compressedDataUrl || '';
    }
  }

  private compressImage(file: File): Promise<string> {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const result = e.target?.result as string;
        if (!result) return resolve('');

        const img = new Image();
        img.onload = () => {
          try {
            const canvas = document.createElement('canvas');
            let width = img.width;
            let height = img.height;
            const maxDim = 1200;

            if (width > maxDim || height > maxDim) {
              if (width > height) {
                height = Math.round((height * maxDim) / width);
                width = maxDim;
              } else {
                width = Math.round((width * maxDim) / height);
                height = maxDim;
              }
            }

            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(img, 0, 0, width, height);
              try {
                const webpUrl = canvas.toDataURL('image/webp', 0.82);
                if (webpUrl && webpUrl.startsWith('data:image/webp')) {
                  return resolve(webpUrl);
                }
              } catch {}
              return resolve(canvas.toDataURL('image/jpeg', 0.82));
            }
          } catch (canvasErr) {
            console.warn('Canvas compression error:', canvasErr);
          }
          resolve(result);
        };
        img.onerror = () => resolve(result);
        img.src = result;
      };
      reader.onerror = () => resolve('');
      reader.readAsDataURL(file);
    });
  }

  private uploadToStorage(file: File, uid: string, onProgress?: (percent: number) => void): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      try {
        const cleanFilename = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const storagePath = `blog-images/${uid}/${Date.now()}-${cleanFilename}`;
        const storageRef = ref(this.storage, storagePath);
        const uploadTask = uploadBytesResumable(storageRef, file, { contentType: file.type });

        uploadTask.on(
          'state_changed',
          (snapshot: UploadTaskSnapshot) => {
            const progress = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
            if (onProgress) onProgress(progress);
          },
          (error) => reject(error),
          async () => {
            try {
              const downloadUrl = await getDownloadURL(uploadTask.snapshot.ref);
              resolve(downloadUrl);
            } catch (err) {
              reject(err);
            }
          }
        );
      } catch (err) {
        reject(err);
      }
    });
  }

  private async testConnection(): Promise<void> {
    try {
      await getDocFromServer(doc(this.db, 'test', 'connection'));
    } catch (error) {
      if (error instanceof Error && error.message.includes('the client is offline')) {
        console.error("Please check your Firebase configuration.");
      }
    }
  }

  private handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
    const errInfo: FirestoreErrorInfo = {
      error: error instanceof Error ? error.message : String(error),
      authInfo: {
        userId: this.auth.currentUser?.uid,
        email: this.auth.currentUser?.email,
        emailVerified: this.auth.currentUser?.emailVerified,
        isAnonymous: this.auth.currentUser?.isAnonymous,
        tenantId: this.auth.currentUser?.tenantId,
        providerInfo: this.auth.currentUser?.providerData?.map(provider => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || []
      },
      operationType,
      path
    };
    console.error('Firestore Error: ', JSON.stringify(errInfo));
    // Errors we raise ourselves are already readable; Firestore ones get translated for the UI
    const code = (error as any)?.code || '';
    if (code === 'permission-denied' || /insufficient permissions/i.test(errInfo.error)) {
      throw new Error(`You don't have permission to ${operationType} this item. If you are an author, your account may still be awaiting approval.`);
    }
    if (code === 'unavailable') {
      throw new Error('Could not reach the database. Check your connection and try again.');
    }
    throw new Error(errInfo.error);
  }

  // --- Authentication ---

  public async signInWithGoogle(): Promise<User> {
    try {
      const provider = new GoogleAuthProvider();
      const result = await signInWithPopup(this.auth, provider);
      return result.user;
    } catch (err) {
      console.error('Error signing in with Google:', err);
      throw err;
    }
  }

  public async signInWithEmail(email: string, pass: string): Promise<User> {
    try {
      const cred = await signInWithEmailAndPassword(this.auth, email, pass);
      return cred.user;
    } catch (err) {
      console.error('Error signing in with Email:', err);
      throw err;
    }
  }

  public async registerWithEmail(email: string, pass: string): Promise<User> {
    try {
      const cred = await createUserWithEmailAndPassword(this.auth, email, pass);
      return cred.user;
    } catch (err) {
      console.error('Error registering with Email:', err);
      throw err;
    }
  }

  public async logOut(): Promise<void> {
    await signOut(this.auth);
  }

  // --- Blog CRUD (Multi-Tenant Ready) ---

  /**
   * Built-in baseline posts/comments live in code, so deleting or editing them can't remove the source.
   * Admins record those ids in `hiddenBaseline`, which every reader checks before showing baseline content.
   */
  private async getHiddenBaselineIds(): Promise<Set<string>> {
    const ids = new Set<string>();
    try {
      const snap = await getDocs(collection(this.db, 'hiddenBaseline'));
      snap.forEach((d) => ids.add(d.id));
    } catch (err) {
      console.warn('Could not read hidden baseline entries:', err);
    }
    return ids;
  }

  private async hideBaselineItem(id: string, kind: 'post' | 'comment'): Promise<void> {
    await setDoc(doc(this.db, 'hiddenBaseline', id), {
      kind,
      hiddenBy: this.currentUser?.uid || '',
      hiddenAt: new Date().toISOString()
    });
  }

  private isBaselinePost(id: string): boolean {
    return BASELINE_POSTS.some((p) => p.id === id);
  }

  /** Admins and the post's own author may manage (edit / delete) a post. */
  public canManagePost(post: BlogPost | null | undefined): boolean {
    const user = this.currentUser;
    if (!user || !post) return false;
    return this.isAdmin(user) || post.authorId === user.uid;
  }

  /** Scheduled posts stay hidden from readers until their publish time; authors and admins still see them. */
  private isVisibleToViewer(post: BlogPost): boolean {
    if (this.canManagePost(post)) return true;
    if (post.status !== 'public') return false;
    const schedule = post.scheduledAt || post.scheduledDate;
    if (schedule) {
      const t = new Date(schedule).getTime();
      if (!isNaN(t) && t > Date.now()) return false;
    }
    return true;
  }

  private withLocalScores(p: BlogPost): BlogPost {
    if (p.id && this.localPostScores.has(p.id)) {
      const s = this.localPostScores.get(p.id)!;
      return { ...p, upvotesCount: s.upvotes, downvotesCount: s.downvotes, score: s.score };
    }
    return p;
  }

  public async getPosts(tenantId?: string): Promise<BlogPost[]> {
    const path = 'posts';
    try {
      const postsMap = new Map<string, BlogPost>();
      const currentUser = this.auth.currentUser;

      if (currentUser && this.isAdmin(currentUser)) {
        // Admins can read every post (public, private, scheduled, drafts) from every author
        const allSnap = await getDocs(collection(this.db, path));
        allSnap.forEach((docSnap) => {
          postsMap.set(docSnap.id, { ...(docSnap.data() as BlogPost), id: docSnap.id });
        });
      } else {
        // 1. Query all public posts (satisfies rule: resource.data.status == 'public')
        const publicSnap = await getDocs(query(collection(this.db, path), where('status', '==', 'public')));
        publicSnap.forEach((docSnap) => {
          postsMap.set(docSnap.id, { ...(docSnap.data() as BlogPost), id: docSnap.id });
        });

        // 2. If a user is signed in, also query their own posts (both public and private drafts)
        if (currentUser) {
          try {
            const userSnap = await getDocs(query(collection(this.db, path), where('authorId', '==', currentUser.uid)));
            userSnap.forEach((docSnap) => {
              postsMap.set(docSnap.id, { ...(docSnap.data() as BlogPost), id: docSnap.id });
            });
          } catch (authErr) {
            console.warn('Could not query author-specific drafts:', authErr);
          }
        }
      }

      // 3. Baseline articles, unless an admin deleted them or replaced them with an edited Firestore copy
      const hidden = await this.getHiddenBaselineIds();
      BASELINE_POSTS.forEach((bp) => {
        if (!postsMap.has(bp.id!) && !hidden.has(bp.id!)) {
          postsMap.set(bp.id!, bp);
        }
      });

      const allPosts = Array.from(postsMap.values())
        .filter((p) => this.isVisibleToViewer(p))
        .map((p) => this.withLocalScores(p));

      // Filter by tenantId if provided (defaults to active tenant if not 'all')
      const targetTenant = tenantId || this.activeTenant;
      const filtered = targetTenant === 'all'
        ? allPosts
        : allPosts.filter(p => !p.tenantId || p.tenantId === targetTenant);

      // Sort newest first
      filtered.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      return filtered;
    } catch (error) {
      console.warn('Firestore posts query returned error, serving baseline dispatches:', error);
      return BASELINE_POSTS.map(p => this.withLocalScores(p));
    }
  }

  public async getPost(id: string): Promise<BlogPost | null> {
    const path = `posts/${id}`;
    let result: BlogPost | null = null;
    try {
      const snap = await getDoc(doc(this.db, 'posts', id));
      if (!snap.exists()) {
        const baseline = BASELINE_POSTS.find(p => p.id === id);
        if (baseline) {
          const hidden = await this.getHiddenBaselineIds();
          result = hidden.has(id) ? null : baseline;
        }
      } else {
        result = { ...(snap.data() as BlogPost), id: snap.id };
      }
    } catch (error) {
      const baseline = BASELINE_POSTS.find(p => p.id === id);
      if (baseline) {
        const hidden = await this.getHiddenBaselineIds();
        result = hidden.has(id) ? null : baseline;
      } else {
        this.handleFirestoreError(error, OperationType.GET, path);
      }
    }

    if (result && !this.isVisibleToViewer(result)) {
      return null;
    }
    return result ? this.withLocalScores(result) : null;
  }

  /** Ad-related fields, omitting undefined values (Firestore rejects undefined). */
  private adFields(source: Partial<BlogPost>, fallback?: BlogPost): Record<string, any> {
    const out: Record<string, any> = {
      showAds: source.showAds !== undefined ? !!source.showAds : (fallback?.showAds ?? true)
    };
    const adSlotId = source.adSlotId !== undefined ? source.adSlotId : fallback?.adSlotId;
    const bottomAdSlotId = source.bottomAdSlotId !== undefined ? source.bottomAdSlotId : fallback?.bottomAdSlotId;
    // When editing, an emptied field must be written as '' so the old value is cleared
    out['adSlotId'] = (adSlotId || '').trim();
    out['bottomAdSlotId'] = (bottomAdSlotId || '').trim();
    return out;
  }

  public async createPost(post: Omit<BlogPost, 'id' | 'authorId' | 'createdAt'>): Promise<string> {
    const currentUser = this.currentUser;
    if (!currentUser) {
      throw new Error('You must be logged in to create a blog post.');
    }

    if (!this.isApprovedAuthor()) {
      throw new Error('Your account is pending administrator approval. An administrator must approve your account before you can write articles.');
    }

    const postId = 'post-' + Date.now() + '-' + Math.random().toString(36).substring(2, 8);
    const path = `posts/${postId}`;

    const postContent = (post.content || post.body || '').trim();
    const scheduleTime = post.scheduledDate || post.scheduledAt || '';

    const newPostData: BlogPost = {
      tenantId: (post.tenantId || this.activeTenant || 'default').trim(),
      title: post.title.trim(),
      description: post.description ? post.description.trim() : '',
      content: postContent,
      body: postContent,
      imageUrl: post.imageUrl ? post.imageUrl.trim() : 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=1200&q=80',
      status: (post.status as any) || 'public',
      ...this.adFields(post),
      upvotesCount: 0,
      downvotesCount: 0,
      score: 0,
      commentsCount: 0,
      scheduledAt: scheduleTime,
      scheduledDate: scheduleTime,
      sourceLinks: post.sourceLinks || [],
      socialLinks: post.socialLinks || [],
      authorId: currentUser.uid,
      authorName: currentUser.displayName || currentUser.email?.split('@')[0] || 'Author',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    try {
      await setDoc(doc(this.db, 'posts', postId), newPostData);
      return postId;
    } catch (error) {
      this.handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  public async updatePost(id: string, updates: Partial<BlogPost>): Promise<void> {
    const currentUser = this.currentUser;
    if (!currentUser) {
      throw new Error('You must be logged in to update a post.');
    }

    if (!this.isApprovedAuthor()) {
      throw new Error('Your account is pending administrator approval. An administrator must approve your account before you can edit articles.');
    }

    const path = `posts/${id}`;
    try {
      const docRef = doc(this.db, 'posts', id);
      const existingSnap = await getDoc(docRef);
      const baseline = BASELINE_POSTS.find((p) => p.id === id);

      let existingData: BlogPost;
      if (existingSnap.exists()) {
        existingData = existingSnap.data() as BlogPost;
      } else if (baseline) {
        existingData = baseline;
      } else {
        throw new Error('Post not found.');
      }

      if (!this.canManagePost(existingData)) {
        throw new Error('Only the article author or an administrator can edit this post.');
      }

      const resolvedContent = updates.content !== undefined
        ? updates.content.trim()
        : (updates.body !== undefined ? updates.body.trim() : existingData.content);
      const resolvedSchedule = updates.scheduledDate !== undefined
        ? updates.scheduledDate
        : (updates.scheduledAt !== undefined ? updates.scheduledAt : (existingData.scheduledAt || ''));

      const updatedPayload: Record<string, any> = {
        title: updates.title !== undefined ? updates.title.trim() : existingData.title,
        description: updates.description !== undefined ? updates.description.trim() : existingData.description || '',
        content: resolvedContent,
        body: resolvedContent,
        imageUrl: updates.imageUrl !== undefined ? updates.imageUrl.trim() : existingData.imageUrl || '',
        status: updates.status !== undefined ? updates.status : existingData.status,
        scheduledAt: resolvedSchedule,
        scheduledDate: resolvedSchedule,
        sourceLinks: updates.sourceLinks !== undefined ? updates.sourceLinks : (existingData.sourceLinks || []),
        socialLinks: updates.socialLinks !== undefined ? updates.socialLinks : (existingData.socialLinks || []),
        ...this.adFields(updates, existingData),
        updatedAt: new Date().toISOString()
      };

      if (existingSnap.exists()) {
        await updateDoc(docRef, updatedPayload);
      } else {
        // First edit of a built-in baseline post: save it to Firestore, then hide the code copy
        const { id: _omit, ...baselineData } = existingData;
        await setDoc(docRef, { ...baselineData, ...updatedPayload });
        await this.hideBaselineItem(id, 'post');
      }
    } catch (error) {
      this.handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  public async deletePost(id: string): Promise<void> {
    const currentUser = this.currentUser;
    if (!currentUser) {
      throw new Error('You must be logged in to delete a post.');
    }

    const path = `posts/${id}`;
    try {
      const docRef = doc(this.db, 'posts', id);
      const snap = await getDoc(docRef);
      const target: BlogPost | undefined = snap.exists()
        ? (snap.data() as BlogPost)
        : BASELINE_POSTS.find((p) => p.id === id);

      if (!target) {
        throw new Error('Post not found.');
      }
      if (!this.canManagePost(target)) {
        throw new Error('Only the article author or an administrator can delete this post.');
      }

      // Remove the post's comments and votes first (the rules check the post's author while it still exists)
      for (const sub of ['comments', 'votes']) {
        const subSnap = await getDocs(collection(this.db, 'posts', id, sub));
        for (let i = 0; i < subSnap.docs.length; i += 450) {
          const batch = writeBatch(this.db);
          subSnap.docs.slice(i, i + 450).forEach((d) => batch.delete(d.ref));
          await batch.commit();
        }
      }

      if (snap.exists()) {
        await deleteDoc(docRef);
      }

      // Built-in posts would otherwise come back on the next load
      if (this.isBaselinePost(id)) {
        await this.hideBaselineItem(id, 'post');
      }

      this.localPostScores.delete(id);
      this.localCommentsCache.delete(id);
    } catch (error) {
      this.handleFirestoreError(error, OperationType.DELETE, path);
    }
  }

  // --- Article Ranking & Up/Down Voting System (Strictly Authenticated) ---

  public async getUserVote(postId: string): Promise<1 | -1 | 0> {
    const user = this.currentUser;
    if (!user) return 0;

    const cacheKey = `${postId}_${user.uid}`;
    if (this.localVotesCache.has(cacheKey)) {
      return this.localVotesCache.get(cacheKey)!;
    }

    try {
      const voteDocRef = doc(this.db, 'posts', postId, 'votes', user.uid);
      const snap = await getDoc(voteDocRef);
      if (snap.exists()) {
        const val = snap.data()?.['vote'] as (1 | -1);
        this.localVotesCache.set(cacheKey, val);
        return val;
      }
    } catch (err) {
      console.warn('Could not read user vote from Firestore:', err);
    }
    return 0;
  }

  public async voteArticle(postId: string, direction: 'up' | 'down'): Promise<{ userVote: 1 | -1 | 0; score: number; upvotes: number; downvotes: number }> {
    const user = this.currentUser;
    if (!user) {
      throw new Error('Authentication required. Only signed-in users can upvote or downvote articles.');
    }

    const currentVote = await this.getUserVote(postId);
    const targetVote: 1 | -1 = direction === 'up' ? 1 : -1;
    let newVote: 1 | -1 | 0 = 0;

    // Toggle off if clicking the same direction again
    if (currentVote === targetVote) {
      newVote = 0;
    } else {
      newVote = targetVote;
    }

    const cacheKey = `${postId}_${user.uid}`;
    this.localVotesCache.set(cacheKey, newVote);

    // Fetch baseline / current post stats
    const post = await this.getPost(postId);
    let upvotes = post?.upvotesCount ?? (post?.score && post.score > 0 ? post.score : 0);
    let downvotes = post?.downvotesCount ?? 0;

    // Apply delta from currentVote to newVote
    if (currentVote === 1) {
      upvotes = Math.max(0, upvotes - 1);
    } else if (currentVote === -1) {
      downvotes = Math.max(0, downvotes - 1);
    }

    if (newVote === 1) {
      upvotes += 1;
    } else if (newVote === -1) {
      downvotes += 1;
    }

    const score = upvotes - downvotes;
    this.localPostScores.set(postId, { upvotes, downvotes, score });

    // Update in Firestore
    try {
      const voteDocRef = doc(this.db, 'posts', postId, 'votes', user.uid);
      if (newVote === 0) {
        await deleteDoc(voteDocRef);
      } else {
        const votePayload: ArticleVote = {
          postId,
          userId: user.uid,
          vote: newVote,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
        await setDoc(voteDocRef, votePayload);
      }

      // Update counters on post document if post is in Firestore
      const postRef = doc(this.db, 'posts', postId);
      await updateDoc(postRef, {
        upvotesCount: upvotes,
        downvotesCount: downvotes,
        score,
        updatedAt: new Date().toISOString()
      }).catch(err => {
        console.warn('Post stats counter update bypassed for offline/baseline dispatch:', err);
      });
    } catch (err) {
      console.warn('Firestore vote persistence bypassed, maintained in active session:', err);
    }

    return { userVote: newVote, score, upvotes, downvotes };
  }

  // --- Article Comments System (Strictly Authenticated) ---

  public async getComments(postId: string): Promise<ArticleComment[]> {
    const commentsList: ArticleComment[] = [];
    const seenIds = new Set<string>();

    try {
      const commentsColl = collection(this.db, 'posts', postId, 'comments');
      const snap = await getDocs(query(commentsColl, orderBy('createdAt', 'asc')));
      snap.forEach((d) => {
        const data = d.data() as ArticleComment;
        seenIds.add(data.id || d.id);
        commentsList.push({ ...data, id: data.id || d.id });
      });
    } catch (err) {
      console.warn('Could not read comments from Firestore:', err);
    }

    // Also include any local comments in session cache
    const local = this.localCommentsCache.get(postId) || [];
    local.forEach((c) => {
      if (!seenIds.has(c.id)) {
        seenIds.add(c.id);
        commentsList.push(c);
      }
    });

    // Sort chronologically ascending
    commentsList.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    return commentsList;
  }

  public async addComment(postId: string, content: string): Promise<ArticleComment> {
    const user = this.currentUser;
    if (!user) {
      throw new Error('Authentication required. Only signed-in users can comment on articles.');
    }

    const clean = content.trim();
    if (!clean) {
      throw new Error('Comment text cannot be empty.');
    }
    if (clean.length > 2000) {
      throw new Error('Comment cannot exceed 2000 characters.');
    }

    const commentId = 'comm-' + Date.now() + '-' + Math.random().toString(36).substring(2, 7);
    const newComment: ArticleComment = {
      id: commentId,
      postId,
      authorId: user.uid,
      authorName: user.displayName || user.email?.split('@')[0] || 'Community Member',
      authorPhotoUrl: user.photoURL || '',
      content: clean,
      createdAt: new Date().toISOString()
    };

    // Persist to Firestore; a failed save must surface instead of pretending the comment was posted
    try {
      await setDoc(doc(this.db, 'posts', postId, 'comments', commentId), newComment);
    } catch (err) {
      this.handleFirestoreError(err, OperationType.CREATE, `posts/${postId}/comments/${commentId}`);
    }

    const currentList = this.localCommentsCache.get(postId) || [];
    currentList.push(newComment);
    this.localCommentsCache.set(postId, currentList);

    // Best-effort counter update (built-in posts have no Firestore document)
    try {
      // Increment comments count on post
      const postRef = doc(this.db, 'posts', postId);
      const postSnap = await getDoc(postRef);
      if (postSnap.exists()) {
        const postData = postSnap.data() as BlogPost;
        const currentCount = postData.commentsCount || 0;
        await updateDoc(postRef, {
          commentsCount: currentCount + 1,
          updatedAt: new Date().toISOString()
        }).catch(() => {});
      }
    } catch (err) {
      console.warn('Comment counter update skipped:', err);
    }

    return newComment;
  }

  public async deleteComment(postId: string, commentId: string): Promise<void> {
    const user = this.currentUser;
    if (!user) {
      throw new Error('Authentication required.');
    }

    try {
      await deleteDoc(doc(this.db, 'posts', postId, 'comments', commentId));

      const currentList = this.localCommentsCache.get(postId) || [];
      this.localCommentsCache.set(postId, currentList.filter(c => c.id !== commentId));

      // Decrement count on post if exists
      const postRef = doc(this.db, 'posts', postId);
      const postSnap = await getDoc(postRef);
      if (postSnap.exists()) {
        const postData = postSnap.data() as BlogPost;
        const currentCount = Math.max(0, (postData.commentsCount || 1) - 1);
        await updateDoc(postRef, {
          commentsCount: currentCount,
          updatedAt: new Date().toISOString()
        }).catch(() => {});
      }
    } catch (err) {
      this.handleFirestoreError(err, OperationType.DELETE, `posts/${postId}/comments/${commentId}`);
    }
  }
}

