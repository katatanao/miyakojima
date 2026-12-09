'use strict';

// 保存先が変わっても、画面には同じしおりデータと更新番号を返す。
const key = 'miyako-journal-2027-v1';
const localServer = document.documentElement.hasAttribute('data-shared');
const firebaseEnabled =
  !localServer &&
  location.protocol !== 'file:' &&
  typeof journalFirebaseEnabled !== 'undefined' &&
  journalFirebaseEnabled &&
  Boolean(journalFirebaseConfig);
const editConflict = 'もう一方が先に保存しました。最新版を確認してから編集し直してください。';

async function readInitialJournal() {
  const response = await fetch('./trip-data.json');
  if (!response.ok) throw Error('しおりの初期データを読み込めません。');
  const state = await response.json();
  if (!isValidJournal(state)) throw Error('しおりの初期データの形式を確認してください。');
  return normalizeJournal(state);
}

function readDeviceJournal() {
  const saved = localStorage.getItem(key);
  if (!saved) return null;
  const data = JSON.parse(saved);
  if (!isValidJournal(data)) throw Error('保存データの形式を確認してください。');
  return normalizeJournal(data);
}

class JournalStore {
  state = null;
  revision = 0;
  shared = localServer;
  firebase = firebaseEnabled;
  firebaseStatus = 'loading';
  connected = false;
  busy = false;
  #cloud;
  #firebaseUser = null;

  get signedIn() {
    return Boolean(this.#firebaseUser);
  }

  signIn() {
    return this.#cloud.signIn();
  }

  signOut() {
    return this.#cloud.signOut();
  }

  async connect(onChange) {
    try {
      // 端末版とPython共有版は、Firebase SDKを読み込まずに使える。
      const { connectFirebaseJournal } = await import('./firebase-journal.mjs');
      this.#cloud = connectFirebaseJournal(journalFirebaseConfig);
      this.#observeFirebase(onChange);
    } catch {
      this.firebaseStatus = 'error';
      onChange();
    }
  }

  #observeFirebase(onChange) {
    this.#cloud.onConnection((connected) => {
      this.connected = connected;
      onChange();
    });
    let unsubscribe;
    this.#cloud.onUser((user) => {
      // アカウントを切り替えたときに、前の購読や表示データを引き継がない。
      unsubscribe?.();
      unsubscribe = undefined;
      this.#firebaseUser = user;
      this.state = null;
      this.revision = 0;
      this.firebaseStatus = user ? 'loading' : 'signed-out';
      onChange();
      if (!user) return;

      unsubscribe = this.#cloud.onJournal(
        (record) => {
          if (user !== this.#firebaseUser) return;
          try {
            this.#applyFirebaseRecord(record);
            this.firebaseStatus = this.state ? 'ready' : 'empty';
          } catch {
            this.firebaseStatus = 'invalid';
          }
          onChange();
        },
        () => {
          if (user !== this.#firebaseUser) return;
          this.firebaseStatus = 'denied';
          onChange();
        }
      );
    });
  }

  #applyFirebaseRecord(record) {
    if (record === null && this.revision === 0) return;
    if (!Number.isSafeInteger(record?.rev) || record.rev < 1) {
      throw Error('共有データの形式を確認してください。');
    }
    if (record.rev < this.revision) return;
    this.state = readFirebaseState(record.state);
    this.revision = record.rev;
  }

  async load() {
    if (this.shared) {
      const response = await fetch('/api/state', { cache: 'no-store' });
      if (!response.ok) throw Error('共有先を読み込めません。');
      const { rev, data } = await response.json();
      if (rev < this.revision) return;
      if (data && !isValidJournal(data)) throw Error('共有データの形式を確認してください。');
      this.state = data ? normalizeJournal(data) : this.state || await readInitialJournal();
      this.revision = rev;
      return;
    }

    // 端末に保存済みなら初期データのダウンロードは不要。
    let saved;
    try {
      saved = readDeviceJournal();
    } catch (error) {
      this.state = await readInitialJournal();
      throw error;
    }
    this.state = saved ?? await readInitialJournal();
  }

  async update(edit, expectedRevision = this.revision) {
    if (this.busy) throw Error('保存中です。少しお待ちください。');
    if (this.firebase) {
      if (this.firebaseStatus !== 'ready' || !this.connected) {
        throw Error('共有先に接続してから保存してください。');
      }
      if (expectedRevision !== this.revision) throw Error(editConflict);
    }
    this.busy = true;
    try {
      // 書き込みに失敗しても、表示中の保存済みデータには編集途中の値を混ぜない。
      const next = structuredClone(this.state);
      edit(next);
      if (this.firebase) {
        await this.#saveToFirebase(next, expectedRevision);
        return;
      }
      if (this.shared) {
        await this.#saveToLocalServer(next, expectedRevision);
      } else {
        localStorage.setItem(key, JSON.stringify(next));
      }
      this.state = next;
    } finally {
      this.busy = false;
    }
  }

  async #saveToFirebase(next, expectedRevision) {
    const editor = this.#firebaseUser;
    const result = await this.#cloud.save(expectedRevision, next);
    if (editor !== this.#firebaseUser) {
      throw Error('ログイン状態が変わりました。共有データを開き直してください。');
    }
    if (result.record) this.#applyFirebaseRecord(result.record);
    if (!result.committed) throw Error(editConflict);
  }

  async #saveToLocalServer(next, expectedRevision) {
    const response = await fetch('/api/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'If-Match': String(expectedRevision) },
      body: JSON.stringify(next)
    });
    if (response.status === 409) {
      await this.load();
      throw Error('もう一方の変更を読み込みました。内容を確認し、もう一度編集してください。');
    }
    if (!response.ok) throw Error('共有先に保存できません。接続を確認してください。');
    const { rev } = await response.json();
    this.revision = rev;
  }
}

const journal = new JournalStore();
