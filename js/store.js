'use strict';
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
  if (!valid(state)) throw Error('しおりの初期データの形式を確認してください。');
  return withGuideDefaults(state);
}

function valid(state) {
  if (!state || !Array.isArray(state.events) || state.events.length !== 4) return false;
  const guide = state.guide;
  if (
    !guide ||
    typeof guide.startDate !== 'string' ||
    !Number.isFinite(Date.parse(guide.startDate)) ||
    !guide.cover ||
    !Array.isArray(guide.days) ||
    guide.days.length !== state.events.length ||
    !guide.days.every((day) => typeof day?.date === 'string' && typeof (day.chapter ?? day.title) === 'string') ||
    !Array.isArray(guide.places) ||
    !guide.places.every((place) => typeof place?.name === 'string') ||
    !guide.eventPhotos
  ) return false;
  const validEvent = (event) => typeof event?.name === 'string' && typeof event.time === 'string';
  const validReservation = (entry) =>
    typeof entry?.id === 'string' && typeof entry.name === 'string' && typeof entry.status === 'string' &&
    typeof entry.url === 'string' && typeof entry.note === 'string';
  const validCost = (item) =>
    item &&
    typeof item.name === 'string' &&
    Number.isFinite(item.plan) &&
    (item.actual === null || Number.isFinite(item.actual));
  const validMemory = (m) =>
    m &&
    typeof m === 'object' &&
    (!m.photo || (typeof m.photo === 'string' && m.photo.startsWith('data:image/jpeg;base64,')));
  const validChecklistItem = (item) =>
    typeof item?.id === 'string' && typeof item.name === 'string' && typeof item.checked === 'boolean';
  return (
    state.events.every((day) => Array.isArray(day) && day.every(validEvent)) &&
    Array.isArray(state.reservations) &&
    state.reservations.every(validReservation) &&
    Array.isArray(state.budget) &&
    state.budget.every(validCost) &&
    Array.isArray(state.lists) &&
    state.lists.every(
      (list) => typeof list?.name === 'string' && Array.isArray(list.items) && list.items.every(validChecklistItem)
    ) &&
    Array.isArray(state.mem) &&
    state.mem.length === 4 &&
    state.mem.every(validMemory) &&
    state.target > 0 &&
    state.limit >= state.target
  );
}

function readDeviceJournal() {
  const saved = localStorage.getItem(key);
  if (!saved) return null;
  const data = JSON.parse(saved);
  if (!valid(data)) throw Error('保存データの形式を確認してください。');
  return withGuideDefaults(data);
}

function withGuideDefaults(state) {
  const { days, places } = state.guide;
  state.guide.days = days.map(({ chapter, ...day }) => ({
    ...day,
    title: chapter ?? day.title,
    note: day.note ?? '航空便・貸出予約以外は目安'
  }));
  const ids = new Set(places.map((place) => place.id));
  // 既存の施設は読み込み時に同じIDを割り当て、次の保存で書き込む。
  state.guide.places = places.map((place, index) => {
    if (typeof place.id === 'string' && place.id) return place;
    let id = `place-${index + 1}`;
    while (ids.has(id)) id += '-';
    return { ...place, id };
  });
  return state;
}

function readSharedJournal(state) {
  const guide = state?.guide;
  const lists = state?.lists ?? [];
  if (!Array.isArray(guide?.days) || !Array.isArray(lists)) {
    throw Error('共有データの形式を確認してください。');
  }

  // Realtime Databaseではnullや空のコレクションは保存されない。
  const data = {
    ...state,
    events: guide.days.map((_, index) => state.events?.[index] ?? []),
    reservations: state.reservations ?? [],
    budget: (state.budget ?? []).map((item) => ({ ...item, actual: item.actual ?? null })),
    lists: lists.map((list) => ({ ...list, items: list?.items ?? [] })),
    mem: guide.days.map((_, index) => state.mem?.[index] ?? {}),
    guide: {
      ...guide,
      places: guide.places ?? [],
      eventPhotos: guide.eventPhotos ?? {}
    }
  };
  if (!valid(data)) throw Error('共有データの形式を確認してください。');
  return withGuideDefaults(data);
}

const journal = {
  state: null,
  revision: 0,
  shared: localServer,
  firebase: firebaseEnabled,
  firebaseStatus: 'loading',
  firebaseUser: null,
  connected: false,
  busy: false,

  async connect(onChange) {
    const { connectFirebaseJournal } = await import('./firebase-journal.mjs');
    this.cloud = connectFirebaseJournal(journalFirebaseConfig);
    this.cloud.onConnection((connected) => {
      this.connected = connected;
      onChange();
    });
    let unsubscribe;
    this.cloud.onUser((user) => {
      unsubscribe?.();
      unsubscribe = undefined;
      this.firebaseUser = user;
      this.state = null;
      this.revision = 0;
      this.firebaseStatus = user ? 'loading' : 'signed-out';
      onChange();
      if (!user) return;

      unsubscribe = this.cloud.onJournal(
        (record) => {
          try {
            this.receiveFirebase(record);
            this.firebaseStatus = this.state ? 'ready' : 'empty';
          } catch {
            this.firebaseStatus = 'invalid';
          }
          onChange();
        },
        () => {
          this.firebaseStatus = 'denied';
          onChange();
        }
      );
    });
  },

  receiveFirebase(record) {
    if (record === null && this.revision === 0) return;
    if (!Number.isSafeInteger(record?.rev) || record.rev < 1) {
      throw Error('共有データの形式を確認してください。');
    }
    if (record.rev < this.revision) return;
    this.state = readSharedJournal(record.state);
    this.revision = record.rev;
  },

  async load() {
    if (this.shared) {
      const response = await fetch('/api/state', { cache: 'no-store' });
      if (!response.ok) throw Error('共有先を読み込めません。');
      const { rev, data } = await response.json();
      if (rev < this.revision) return;
      if (data && !valid(data)) throw Error('共有データの形式を確認してください。');
      this.state = data ? withGuideDefaults(data) : this.state || await readInitialJournal();
      this.revision = rev;
    } else {
      this.state = await readInitialJournal();
      const saved = readDeviceJournal();
      if (saved) this.state = saved;
    }
  },

  async update(edit, expectedRevision = this.revision) {
    if (this.busy) throw Error('保存中です。少しお待ちください。');
    if (this.firebase) {
      if (this.firebaseStatus !== 'ready' || !this.connected)
        throw Error('共有先に接続してから保存してください。');
      if (expectedRevision !== this.revision) throw Error(editConflict);
    }
    this.busy = true;
    try {
      const next = structuredClone(this.state);
      edit(next);
      if (this.firebase) {
        const sharedState = { ...next, mem: next.mem.map(({ photo, ...memory }) => memory) };
        const editor = this.firebaseUser;
        const result = await this.cloud.save(expectedRevision, sharedState);
        if (editor !== this.firebaseUser)
          throw Error('ログイン状態が変わりました。共有データを開き直してください。');
        if (result.record) this.receiveFirebase(result.record);
        if (!result.committed) throw Error(editConflict);
        return;
      }
      if (this.shared) {
        const response = await fetch('/api/state', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'If-Match': String(this.revision) },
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
