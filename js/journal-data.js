'use strict';

// しおりのデータ形式、共通の分類、入力値の扱いをまとめる。画面や通信には依存しない。
const budgetCategories = ['パック', '食事', '観光', '交通', 'その他'];

function findChecklist(state, name) {
  return state.lists.find((list) => list.name === name);
}

function mapSearchUrl(place) {
  if (typeof place !== 'string') return '';
  const query = place.trim();
  if (!query) return '';
  const params = new URLSearchParams({ api: '1', query });
  return 'https://www.google.com/maps/search/?' + params;
}

function httpUrl(value) {
  // 入力されたリンクを href に渡す前に、WebページのURLだけを通す。
  if (!value) return '';
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
  } catch {
    return '';
  }
  return '';
}

function isValidJournal(state) {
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
  ) {
    return false;
  }
  const validEvent = (event) => typeof event?.name === 'string' && typeof event.time === 'string';
  const validReservation = (entry) =>
    typeof entry?.id === 'string' &&
    typeof entry.name === 'string' &&
    typeof entry.status === 'string' &&
    typeof entry.url === 'string' &&
    typeof entry.note === 'string';
  const validCost = (item) =>
    item &&
    typeof item.name === 'string' &&
    Number.isFinite(item.plan) &&
    (item.actual === null || Number.isFinite(item.actual));
  const validMemory = (memory) =>
    memory && typeof memory === 'object' && (memory.note === undefined || typeof memory.note === 'string');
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

function normalizeJournal(state) {
  // 旧データに写真が含まれていても、旅の記録はメモ本文だけを引き継ぐ。
  state.mem = state.mem.map(({ note }) => note === undefined ? {} : { note });
  const { days, places } = state.guide;
  // 旧データはホームに出ていた chapter を共通タイトルに移し、固定文言をメモの初期値にする。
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

function readFirebaseState(state) {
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
  if (!isValidJournal(data)) throw Error('共有データの形式を確認してください。');
  return normalizeJournal(data);
}
