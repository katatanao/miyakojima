'use strict';
const key = 'miyako-journal-2027-v1';
const localServer = document.documentElement.hasAttribute('data-shared');
const firebaseEnabled = !localServer && location.protocol !== 'file:' &&
  typeof journalFirebaseEnabled !== 'undefined' && journalFirebaseEnabled && Boolean(journalFirebaseConfig);
const editConflict = 'もう一方が先に保存しました。最新版を確認してから編集し直してください。';
function initial() {
  const events = itinerary.map((entries, day) => entries.map(([time,name,place='',r=''], index) => ({
    id: day + '-' + index, time, name, place, r, note: '',
    status: r ? '' : name.includes('気分') ? '当日判断' : '予定'
  })));
  return {
    events,
    rs: Object.fromEntries(Object.entries(reservations).map(([id,entry]) => [id,{status:entry[1],note:''}])),
    budget: costs.map(([group,name,plan]) => ({group,name,plan,actual:null})),
    lists: {
      '予約・確認': [...tasks],
      'ふたり共通': ['予約明細','充電器','日焼け止め','防水バッグ'],
      'ひとり目': ['運転免許証','水着','着替え'],
      'ふたり目': ['本人確認書類','水着','着替え']
    },
    checks: {}, mem: [{},{},{},{}], target: 350000, limit: 370000
  };
}

function valid(state) {
  if (!state || !Array.isArray(state.events) || state.events.length !== 4) return false;
  const validEvent = e => e && typeof e.name === 'string' && typeof e.time === 'string'
    && (!e.r || Object.hasOwn(reservations, e.r));
  const validCost = item => item && typeof item.name === 'string' && Number.isFinite(item.plan)
    && (item.actual === null || Number.isFinite(item.actual));
  const validMemory = m => m && typeof m === 'object' && (!m.photo ||
    (typeof m.photo === 'string' && m.photo.startsWith('data:image/jpeg;base64,')));
  return state.events.every(day => Array.isArray(day) && day.every(validEvent))
    && Object.keys(reservations).every(id => typeof state.rs?.[id]?.status === 'string')
    && Array.isArray(state.budget) && state.budget.every(validCost)
    && state.lists && Object.values(state.lists).every(items => Array.isArray(items) && items.every(label => typeof label === 'string'))
    && state.checks && Array.isArray(state.mem) && state.mem.length === 4 && state.mem.every(validMemory)
    && state.target > 0 && state.limit >= state.target;
}

function readDeviceJournal() {
  const saved = localStorage.getItem(key);
  if (!saved) return null;
  const data = JSON.parse(saved);
  if (!valid(data)) throw Error('保存データの形式を確認してください。');
  return data;
}

const journal = {
  state: initial(),
  revision: 0,
  shared: localServer,
  firebase: firebaseEnabled,
  firebaseStatus: 'loading',
  firebaseUser: null,
  connected: false,
  busy: false,

  async connect(onChange) {
    const {connectFirebaseJournal} = await import('./firebase-journal.mjs');
    this.cloud = connectFirebaseJournal(journalFirebaseConfig);
    this.cloud.onConnection(connected => {
      this.connected = connected;
      onChange();
    });
    let unsubscribe;
    this.cloud.onUser(user => {
      unsubscribe?.();
      unsubscribe = undefined;
      this.firebaseUser = user;
      this.state = initial();
      this.revision = 0;
      this.firebaseStatus = user ? 'loading' : 'signed-out';
      onChange();
      if (!user) return;

      unsubscribe = this.cloud.onJournal(record => {
        try {
          this.receiveFirebase(record);
          this.firebaseStatus = 'ready';
        } catch {
          this.firebaseStatus = 'invalid';
        }
        onChange();
      }, () => {
        this.firebaseStatus = 'denied';
        onChange();
      });
    });
  },

  receiveFirebase(record) {
    if (record === null && this.revision === 0) return;
    if (!Number.isSafeInteger(record?.rev) || record.rev < 1 || typeof record.stateJson !== 'string') {
      throw Error('共有データの形式を確認してください。');
    }
    if (record.rev < this.revision) return;
    const data = JSON.parse(record.stateJson);
    if (!valid(data)) throw Error('共有データの形式を確認してください。');
    this.state = data;
    this.revision = record.rev;
  },

  async load() {
    if (this.shared) {
      const response = await fetch('/api/state', {cache: 'no-store'});
      if (!response.ok) throw Error('共有先を読み込めません。');
      const {rev, data} = await response.json();
      if (rev < this.revision) return;
      if (data && !valid(data)) throw Error('共有データの形式を確認してください。');
      this.state = data || initial();
      this.revision = rev;
    } else {
      this.state = readDeviceJournal() || initial();
    }
  },

  async update(edit, expectedRevision = this.revision) {
    if (this.busy) throw Error('保存中です。少しお待ちください。');
    if (this.firebase) {
      if (this.firebaseStatus !== 'ready' || !this.connected) throw Error('共有先に接続してから保存してください。');
      if (expectedRevision !== this.revision) throw Error(editConflict);
    }
    this.busy = true;
    try {
      const next = structuredClone(this.state);
      edit(next);
      if (this.firebase) {
        const sharedState = {...next, mem: next.mem.map(({photo, ...memory}) => memory)};
        const editor = this.firebaseUser;
        const result = await this.cloud.save(expectedRevision, JSON.stringify(sharedState));
        if (editor !== this.firebaseUser) throw Error('ログイン状態が変わりました。共有データを開き直してください。');
        if (result.record) this.receiveFirebase(result.record);
        if (!result.committed) throw Error(editConflict);
        return;
      }
      if (this.shared) {
        const response = await fetch('/api/state', {
          method: 'PUT',
          headers: {'Content-Type': 'application/json', 'If-Match': String(this.revision)},
          body: JSON.stringify(next)
        });
        if (response.status === 409) {
          await this.load();
          throw Error('もう一方の変更を読み込みました。内容を確認し、もう一度編集してください。');
        }
        if (!response.ok) throw Error('共有先に保存できません。接続を確認してください。');
        this.revision = (await response.json()).rev;
      } else {
        localStorage.setItem(key, JSON.stringify(next));
      }
      this.state = next;
    } finally {
      this.busy = false;
    }
  }
};
