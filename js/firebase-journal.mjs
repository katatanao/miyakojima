import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  get,
  getDatabase,
  onValue,
  ref,
  runTransaction
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';

export function connectFirebaseJournal(config) {
  const app = initializeApp(config);
  const auth = initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence],
    popupRedirectResolver: browserPopupRedirectResolver
  });
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const database = getDatabase(app);
  const sharedJournal = ref(database, 'journal');

  return {
    signIn: () => signInWithPopup(auth, provider),
    signOut: () => signOut(auth),
    onUser: (callback) => onAuthStateChanged(auth, callback),
    onConnection: (callback) =>
      onValue(ref(database, '.info/connected'), (snapshot) => callback(snapshot.val() === true)),
    onJournal: (callback, onError) =>
      onValue(sharedJournal, (snapshot) => callback(snapshot.val()), onError),

    async save(revision, state) {
      // 更新番号が先に進んでいたら、書き込まず最新版を画面に戻す。
      const snapshot = await get(sharedJournal);
      const record = snapshot.val();
      if ((record?.rev ?? 0) !== revision) return { committed: false, record };

      const result = await runTransaction(
        sharedJournal,
        (current) => {
          // 初回はFirebaseのキャッシュが空の場合がある。実際の更新番号はルールでも検証する。
          if (current && current.rev !== revision) return;
          return { rev: revision + 1, state };
        },
        // サーバーが受け付けるまで、共有画面に未確定の内容を表示しない。
        { applyLocally: false }
      );
      return { committed: result.committed, record: result.snapshot.val() };
    }
  };
}
