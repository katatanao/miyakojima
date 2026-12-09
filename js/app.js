'use strict';

const app = document.querySelector('#app');
const dlg = document.querySelector('#dlg');
const nav = document.querySelector('#nav');
const notice = document.querySelector('#notice');
const syncNotice = document.querySelector('#sync-notice');
const dialogNotice = document.querySelector('#dialog-notice');
const menuButton = document.querySelector('#menu');
const pages = [
  ['home', 'ホーム', 'M2 11l10-8 10 8 M5 9v12h5v-6h4v6h5V9'],
  ['schedule', '日程', 'M3 5h18v16H3z M3 10h18 M7 2v6 M17 2v6'],
  ['map', '地図', 'M12 22s8-9 8-14A8 8 0 004 8c0 5 8 14 8 14z M15 9a3 3 0 11-6 0 3 3 0 016 0'],
  ['budget', '予算', 'M3 6h17v14H3z M3 6l14-4v4 M15 11h6v5h-6z'],
  ['prep', '準備', 'M5 4h14v18H5z M9 2h6v4H9z M8 13l3 3 5-6']
];
const reservationStatuses = [
  '店舗未定',
  '未予約',
  '実施決定・未予約',
  '予約済み',
  'キャンセル'
];
const budgetCategories = ['パック', '食事', '観光', '交通', 'その他'];
let page = 'home';
let day = 0;
let dialogRevision = 0;

const yen = (value) => value.toLocaleString('ja-JP') + '円';
function mapSearchUrl(place) {
  if (typeof place !== 'string') return '';
  const query = place.trim();
  if (!query) return '';
  const params = new URLSearchParams({ api: '1', query });
  return 'https://www.google.com/maps/search/?' + params;
}

function httpUrl(value) {
  if (!value) return '';
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
  } catch {
    return '';
  }
  return '';
}

// Bind the HTML templates using DOM properties; user text is always plain text.
function bind(node, values) {
  if (node.hasAttribute('data-each')) {
    const items = values[node.dataset.each];
    node.removeAttribute('data-each');
    for (const item of items) {
      const copy = node.cloneNode(true);
      node.before(copy);
      bind(copy, item);
    }
    node.remove();
    return;
  }
  if (node.dataset.if && !values[node.dataset.if]) {
    node.remove();
    return;
  }
  if (node.dataset.part) {
    node.replaceChildren(view(node.dataset.part, values));
    return;
  }
  if (node.dataset.text) node.textContent = values[node.dataset.text] ?? '';
  if (node.dataset.checked) node.checked = !!values[node.dataset.checked];
  if (node.dataset.bindAction) {
    const [action, ...args] = values[node.dataset.bindAction];
    node.dataset.act = action;
    node.dataset.args = JSON.stringify(args);
  }
  for (const attribute of Array.from(node.attributes)) {
    if (attribute.name.startsWith('data-attr-')) {
      node.setAttribute(attribute.name.slice(10), values[attribute.value]);
    }
  }
  if (values.active && node.matches('button[data-bind-action]')) {
    node.classList.add('active');
    node.setAttribute('aria-current', 'true');
  }
  for (const child of Array.from(node.children)) bind(child, values);
}

function view(id, values = {}) {
  const fragment = document.getElementById(id).content.cloneNode(true);
  for (const node of Array.from(fragment.children)) bind(node, values);
  return fragment;
}

function dayLinks(action = 'day') {
  return journal.state.guide.days.map(({ date, title }, index) => ({
    date,
    title,
    label: 'Day ' + (index + 1),
    action: [action, index],
    active: action === 'day' && index === day
  }));
}

function homeModel() {
  const { guide } = journal.state;
  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
  const daysLeft = Math.round((Date.parse(guide.startDate) - Date.parse(today)) / 86400000);
  const checklist = findChecklist(journal.state, '予約・確認')?.items ?? [];
  const traveling = daysLeft <= 0 && daysLeft > -guide.days.length;
  return {
    ...guide.cover,
    subtitle: guide.cover.year + '年の新婚旅行',
    endDateLabel: '— ' + guide.cover.end,
    countdown:
      daysLeft > 0
        ? '出発まで あと' + daysLeft + '日'
        : traveling
          ? '今日は Day ' + (1 - daysLeft)
          : '旅の思い出',
    today: traveling && ['schedule', -daysLeft],
    progress:
      '準備・確認　' +
      checklist.filter((item) => item.checked).length +
      ' / ' +
      checklist.length,
    days: dayLinks('schedule')
  };
}

function mapModel() {
  const { guide } = journal.state;
  const stops = journal.state.events[day]
    .map((event) => ({ ...event, url: mapSearchUrl(event.place) }))
    .filter((stop) => stop.url);
  return {
    stops,
    dayLabel: 'Day ' + (day + 1),
    title: guide.days[day].title,
    places: guide.places
      .filter((place) => place.day === day + 1 || place.day === 0)
      .map((place) => ({ ...place, url: httpUrl(place.url), action: ['place', place.id] }))
  };
}

function budgetModel() {
  const state = journal.state;
  const sum = (list) => list.reduce((n, item) => n + (item.actual ?? item.plan), 0);
  const total = sum(state.budget);
  const booked = sum(state.budget.filter((item) => item.group === 'パック'));
  const costs = state.budget.map((item, index) => ({
    ...item,
    action: ['cost', index],
    amounts: '予定 ' + yen(item.plan) + ' ／ 実績 ' + (item.actual === null ? '未入力' : yen(item.actual))
  }));
  const groups = [];
  for (const group of budgetCategories) {
    const items = costs.filter((item) => item.group === group);
    if (items.length || group === 'その他') {
      groups.push({ label: group + '　' + yen(sum(items)), items, empty: !items.length });
    }
  }
  return {
    groups,
    total: yen(total),
    amount: total,
    target: state.target,
    targetLabel: yen(state.target),
    remaining: yen(state.target - total),
    limitRemaining: yen(state.limit - total),
    booked: yen(booked),
    other: yen(total - booked),
    paid: yen(state.budget.reduce((n, item) => n + (item.actual ?? 0), 0))
  };
}

function findChecklist(state, name) {
  return state.lists.find((list) => list.name === name);
}

function preparationModel() {
  const groups = journal.state.lists.map(({ name, items }) => ({
    name,
    action: ['checkItem', name],
    items: items.map((item) => ({
      ...item,
      group: name,
      editLabel: item.name + 'を編集',
      action: ['checkItem', name, item.id]
    }))
  }));
  const reservations = groups.filter((group) => group.name === '予約・確認');
  const pending = reservations[0]?.items.filter((item) => !item.checked).length ?? 0;
  return {
    reservations,
    packing: groups.filter((group) => group.name !== '予約・確認'),
    outstanding: '未完了 ' + pending + '件'
  };
}

function eventIcon(name) {
  if (/食|ランチ|しゃぶ|居酒屋/.test(name)) return 'M5 3v6q3 4 6 0V3 M8 3v18 M18 3v18 M18 3q-6 5-3 10h3';
  if (/プール|ビーチ|シュノーケリング/.test(name)) return 'M2 9q3-4 6 0t6 0t6 0 M2 15q3-4 6 0t6 0t6 0';
  if (/空港.*(出発|到着)/.test(name)) return 'M2 13l8-3 5-7 2 1-3 7 6 4-1 2-7-2-5 4-1-1 3-5z';
  if (/星空|晩酌|BAR/.test(name)) return 'M12 2l3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1z';
  if (/カフェ/.test(name)) return 'M4 7h12v6a6 6 0 01-12 0z M16 8h2a3 3 0 010 6h-2 M3 21h15';
  if (/ホテル|チェック/.test(name)) return pages[0][2];
  return pages[2][2];
}

function scheduleModel() {
  const { guide } = journal.state;
  const dayGuide = guide.days[day];
  const [date, weekday] = dayGuide.date.split(' ');
  return {
    title: dayGuide.title,
    note: dayGuide.note,
    headingAction: ['editDayHeading', day],
    stampDate: date.replace('.', '/'),
    weekday,
    dayLabel: 'Day ' + (day + 1),
    rain: dayGuide.rain,
    events: journal.state.events[day].map((event) => ({
      ...event,
      ...guide.eventPhotos[event.id],
      icon: eventIcon(event.name),
      action: ['event', event.id]
    }))
  };
}

const models = {
  home: homeModel,
  map: mapModel,
  budget: budgetModel,
  schedule: scheduleModel,
  book: () => ({
    empty: journal.state.reservations.length === 0,
    items: journal.state.reservations.map((reservation) => ({
      ...reservation,
      url: httpUrl(reservation.url),
      action: ['reserve', reservation.id]
    }))
  }),
  prep: preparationModel,
  memory: () => ({
    date: journal.state.guide.days[day].date,
    photo: !journal.firebase && journal.state.mem[day].photo,
    note: journal.state.mem[day].note || 'この日覚えておきたいことを、一言から。',
    editLabel: journal.firebase ? '一言を編集' : '写真・一言を編集'
  })
};

function firebaseStatusModel() {
  const messages = {
    loading: '共有データに接続しています…',
    empty: 'Firebaseにしおりのデータを登録してください。',
    denied: 'このアカウントには共有データを開く権限がありません。',
    invalid: '共有データの形式を確認してください。',
    error: '共有先に接続できません。接続を確認してページを開き直してください。'
  };
  const status = journal.firebaseStatus;
  return { message: messages[status], signOut: Boolean(journal.firebaseUser) };
}

function render() {
  app.replaceChildren();
  if (journal.firebase) {
    const ready = journal.firebaseStatus === 'ready';
    nav.hidden = !ready;
    menuButton.hidden = !ready;
    syncNotice.textContent =
      ready && !journal.connected ? '共有先に再接続しています。保存は接続後にできます。' : '';
    if (!ready) {
      nav.replaceChildren();
      if (journal.firebaseStatus === 'signed-out') {
        app.append(view('firebase-login'));
      } else {
        app.append(view('firebase-status', firebaseStatusModel()));
      }
      return;
    }
  }
  if (!journal.state) {
    nav.hidden = true;
    menuButton.hidden = true;
    return;
  }
  nav.hidden = false;
  menuButton.hidden = false;
  if (['schedule', 'map', 'memory'].includes(page)) app.append(view('tabs', { days: dayLinks() }));
  app.append(view(page, models[page]()));
  nav.replaceChildren(
    ...pages.map(([id, label, icon]) =>
      view('nav-item', { label, icon, active: page === id, action: ['go', id] })
    )
  );
}

function go(destination, index = day) {
  page = destination;
  day = index;
  dlg.close();
  notice.textContent = '';
  render();
  window.scrollTo(0, 0);
}

function modal(title, template, values = {}) {
  dialogRevision = journal.revision;
  dialogNotice.textContent = '';
  dlg.classList.toggle('contents-dialog', template === 'menu-view');
  document.querySelector('#dialog-title').textContent = title;
  document.querySelector('#dialog-content').replaceChildren(view(template, values));
  if (!dlg.open) dlg.showModal();
}

function isDialogBackdrop(event) {
  if (event.target !== dlg) return false;
  const bounds = dlg.getBoundingClientRect();
  return event.clientX < bounds.left || event.clientX >= bounds.right ||
    event.clientY < bounds.top || event.clientY >= bounds.bottom;
}

function editForm(title, template, values, save) {
  modal(title, template, values);
  const form = dlg.querySelector('form');
  for (const input of form.elements) {
    if (input.name && input.name in values && !['checkbox', 'file'].includes(input.type)) {
      input.value = values[input.name] ?? '';
    }
  }
  form.onsubmit = async (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    if (data.name !== undefined && !data.name.trim()) return alert('項目名を入力してください。');
    await save(data);
  };
}

function showNotice(message) {
  const target = dlg.open ? dialogNotice : notice;
  target.textContent = message;
}

async function change(edit, expectedRevision = dlg.open ? dialogRevision : journal.revision) {
  if (journal.busy) return;
  const submit = dlg.querySelector('form button.primary');
  if (submit) submit.disabled = true;
  try {
    await journal.update(edit, expectedRevision);
    dlg.close();
    render();
    notice.textContent = '保存しました。';
  } catch (error) {
    if (!journal.firebase) dlg.close();
    render();
    const message =
      error.name === 'QuotaExceededError'
        ? '容量不足のため保存できません。写真を減らしてください。'
        : error.message;
    showNotice(message);
  } finally {
    if (submit) submit.disabled = false;
  }
}

function editEvent(id) {
  const old = journal.state.events[day].find((e) => e.id === id) || {
    time: '12:00',
    name: '',
    place: '',
    note: ''
  };
  editForm(
    id ? '予定の詳細' : '予定を追加',
    'event-form',
    {
      ...old,
      map: mapSearchUrl(old.place),
      remove: id && ['deleteEvent', id]
    },
    (data) =>
      change((state) => {
        const events = state.events[day];
        const entry = {
          id: id || 'e' + Date.now(),
          time: data.time,
          name: data.name.trim(),
          place: data.place.trim(),
          note: data.note
        };
        if (id) {
          const eventIndex = events.findIndex((event) => event.id === id);
          events[eventIndex] = entry;
        } else {
          events.push(entry);
        }
        events.sort((a, b) => a.time.localeCompare(b.time));
      })
  );
}

function editDayHeading(index) {
  const heading = journal.state.guide.days[index];
  if (!heading) return;

  editForm('タイトル・メモを編集', 'day-heading-form', heading, (data) => {
    const title = data.title.trim();
    if (!title) {
      showNotice('タイトルを入力してください。');
      return;
    }
    return change((state) => {
      const dayGuide = state.guide.days[index];
      dayGuide.title = title;
      dayGuide.note = data.note.trim();
    });
  });
}

function editReservation(id) {
  const reservation = journal.state.reservations.find((item) => item.id === id);
  if (id && !reservation) return;

  editForm(
    reservation ? '予約を編集' : '予約を追加',
    'reservation-form',
    {
      status: '未予約',
      ...reservation,
      statuses: reservationStatuses.map((status) => ({ status })),
      remove: reservation && ['deleteReservation', id]
    },
    (data) => {
      const enteredUrl = data.url.trim();
      const url = httpUrl(enteredUrl);
      if (enteredUrl && !url) {
        showNotice('予約先リンクには http:// または https:// のURLを入力してください。');
        return;
      }
      if (!reservationStatuses.includes(data.status)) {
        showNotice('予約状況を選択してください。');
        return;
      }
      return change((state) => {
        const entry = {
          id: id || crypto.randomUUID(),
          name: data.name.trim(),
          status: data.status,
          url,
          note: data.note
        };
        if (reservation) {
          const index = state.reservations.findIndex((item) => item.id === id);
          if (index >= 0) state.reservations[index] = entry;
        } else {
          state.reservations.push(entry);
        }
      });
    }
  );
}

function editPlace(id) {
  const { guide } = journal.state;
  const place = guide.places.find((item) => item.id === id);
  if (id && !place) return;

  const days = [
    { value: '0', label: '全日共通' },
    ...guide.days.map((dayGuide, index) => ({
      value: String(index + 1),
      label: `Day ${index + 1}（${dayGuide.date}）`
    }))
  ];
  editForm(
    place ? '施設を編集' : '施設を追加',
    'place-form',
    { day: day + 1, ...place, days, remove: place && ['deletePlace', id] },
    (data) => {
      const enteredUrl = data.url.trim();
      const url = httpUrl(enteredUrl);
      if (enteredUrl && !url) {
        showNotice('公式URLには http:// または https:// のURLを入力してください。');
        return;
      }
      if (!days.some((option) => option.value === data.day)) {
        showNotice('表示日を選択してください。');
        return;
      }

      return change((state) => {
        const places = state.guide.places;
        const entry = {
          id: id || crypto.randomUUID(),
          name: data.name.trim(),
          day: Number(data.day),
          url,
          note: data.note
        };
        if (place) {
          const index = places.findIndex((item) => item.id === id);
          if (index >= 0) places[index] = entry;
        } else {
          places.push(entry);
        }
      });
    }
  );
}

function editCost(index) {
  const budget = journal.state.budget;
  const isNew = index === -1;
  const item = budget[index];
  if (!isNew && !item) return;
  editForm(
    isNew ? '費用を追加' : '費用を編集',
    'cost-form',
    {
      ...item,
      group: item?.group ?? '',
      groups: budgetCategories.map((group) => ({ group })),
      remove: !isNew && ['delCost', index]
    },
    (data) => {
      if (!budgetCategories.includes(data.group)) {
        showNotice('分類を選択してください。');
        return;
      }
      return change((state) => {
        const updated = {
          group: data.group,
          name: data.name.trim(),
          plan: Number(data.plan),
          actual: data.actual === '' ? null : Number(data.actual)
        };
        if (isNew) {
          state.budget.push(updated);
        } else {
          state.budget[index] = updated;
        }
      });
    }
  );
}

function editChecklistItem(group, id) {
  const list = findChecklist(journal.state, group);
  if (!list) return;
  const item = list.items.find((entry) => entry.id === id);
  if (id && !item) return;

  editForm(
    item ? '項目を編集' : '項目を追加',
    'check-form',
    { name: item?.name ?? '', remove: item && ['deleteCheckItem', group, id] },
    (data) => change((state) => {
      const items = findChecklist(state, group).items;
      const name = data.name.trim();
      if (item) {
        const current = items.find((entry) => entry.id === id);
        if (current) current.name = name;
      } else {
        items.push({ id: crypto.randomUUID(), name, checked: false });
      }
    })
  );
}

async function photoData(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.7);
}

function menu() {
  // Firebase共有を終了するとき「この端末の控えを保存」も戻す場合は、データの有無をメニューに渡す。
  /*
  let hasDeviceData = false;
  if (journal.firebase) {
    try {
      hasDeviceData = Boolean(readDeviceJournal());
    } catch {
      // 読み込めないデータの書き出しは表示しない。
    }
  }
  */
  const destinations = [
    ...pages,
    ['book', '予約一覧', 'M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4V6zm10 2v1m0 3v1m0 3v1'],
    ['memory', '旅の記録', 'M6 4h14v16H6V4zM4 8h4M4 12h4M4 16h4m3-7h6m-6 5h6']
  ];
  modal('しおりの目次', 'menu-view', {
    items: destinations.map(([id, label, icon]) => ({
      label,
      icon,
      action: ['go', id]
    })),
    sharedAccount: journal.firebase,
    // 「この端末の控えを保存」を戻すときは上の処理と合わせて有効にする。
    // hasDeviceData
  });
}

async function signInToJournal() {
  const button = app.querySelector('[data-act="firebase-sign-in"]');
  if (!button || button.disabled) return;
  button.disabled = true;
  notice.textContent = '';
  try {
    await journal.cloud.signIn();
  } catch (error) {
    if (error.code !== 'auth/popup-closed-by-user') {
      notice.textContent = 'Googleログインを開けませんでした。ブラウザで開き直してお試しください。';
    }
  } finally {
    button.disabled = false;
  }
}

async function signOutOfJournal() {
  try {
    await journal.cloud.signOut();
    notice.textContent = '';
  } catch {
    showNotice('ログアウトできませんでした。もう一度お試しください。');
  }
}

/* Firebase共有を終了するとき、共有が有効なうちに控えを保存し、端末版で復元するために残す。
 * 再開するときは、目次のボタンと actions の登録も有効にする。
 */
/*
function backup() {
  downloadBackup(journal.state, 'miyako-backup.json');
}

function backupDevice() {
  try {
    const data = readDeviceJournal();
    if (!data) throw Error('この端末に保存済みのデータがありません。');
    downloadBackup(data, 'miyako-backup-device.json');
  } catch (error) {
    showNotice(error.message);
  }
}

function downloadBackup(state, filename) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify({ version: 1, state })], { type: 'application/json' })
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function restore() {
  const expectedRevision = journal.revision;
  const picker = document.createElement('input');
  picker.type = 'file';
  picker.accept = '.json';
  picker.onchange = async () => {
    try {
      const data = JSON.parse(await picker.files[0].text());
      if (data.version !== 1 || !valid(data.state)) throw Error();
      if (confirm('現在の内容を控えの内容に置き換えますか？')) {
        await change((state) => Object.assign(state, data.state), expectedRevision);
      }
    } catch {
      alert('このしおりの控えを選んでください。');
    }
  };
  picker.click();
}
*/

const actions = {
  go,
  day: (index) => go(page, index),
  schedule: (index) => go('schedule', index),
  close: () => dlg.close(),
  event: editEvent,
  editDayHeading,
  cost: editCost,
  // Firebase共有の終了にあわせて控えを有効にするときに戻す。
  // backup,
  // restore,
  // 'backup-device': backupDevice,
  'firebase-sign-in': signInToJournal,
  'firebase-sign-out': signOutOfJournal,
  reserve: editReservation,
  place: editPlace,
  deletePlace: (id) => {
    if (confirm('この施設・観光情報を削除しますか？')) {
      change((state) => {
        state.guide.places = state.guide.places.filter((place) => place.id !== id);
      });
    }
  },
  deleteReservation: (id) => {
    if (confirm('この予約を削除しますか？')) {
      change((state) => {
        state.reservations = state.reservations.filter((item) => item.id !== id);
      });
    }
  },
  limits: () =>
    editForm('目標・上限', 'limit-form', journal.state, (data) => {
      if (+data.limit < +data.target) return alert('上限は目標額以上にしてください。');
      return change((state) => {
        state.target = +data.target;
        state.limit = +data.limit;
      });
    }),
  checkItem: editChecklistItem,
  deleteCheckItem: (group, id) => {
    if (confirm('この項目を削除しますか？')) {
      change((state) => {
        const list = findChecklist(state, group);
        list.items = list.items.filter((item) => item.id !== id);
      });
    }
  },
  deleteEvent: (id) => {
    if (confirm('この予定を削除しますか？')) {
      change((state) => {
        state.events[day] = state.events[day].filter((e) => e.id !== id);
      });
    }
  },
  delCost: (index) => {
    if (confirm('この費用を削除しますか？')) {
      change((state) => state.budget.splice(index, 1));
    }
  },
  memedit: () =>
    editForm(
      '思い出を編集',
      'memory-form',
      { ...journal.state.mem[day], allowPhoto: !journal.firebase },
      async (data) => {
        let photo = data.remove ? '' : journal.state.mem[day].photo || '';
        try {
          if (data.pic?.size) photo = await photoData(data.pic);
        } catch {
          return alert('写真を読み込めません。JPEGまたはPNGをお試しください。');
        }
        await change((state) => {
          state.mem[day] = { note: data.note, photo };
        });
      }
    )
};

let pressedDialogBackdrop = false;
dlg.addEventListener('pointerdown', (event) => {
  pressedDialogBackdrop = isDialogBackdrop(event);
});
dlg.addEventListener('click', (event) => {
  const dismiss = pressedDialogBackdrop && isDialogBackdrop(event);
  pressedDialogBackdrop = false;
  if (dismiss) dlg.close();
});

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-act],[data-go]');
  if (button?.dataset.go) {
    go(button.dataset.go);
  } else if (button && Object.hasOwn(actions, button.dataset.act)) {
    const args = JSON.parse(button.dataset.args || '[]');
    actions[button.dataset.act](...args);
  }
});
document.addEventListener('change', (event) => {
  if (event.target.matches('[data-check]')) {
    const { checked, dataset } = event.target;
    change((state) => {
      const list = findChecklist(state, dataset.group);
      const item = list?.items.find((entry) => entry.id === dataset.check);
      if (item) item.checked = checked;
    });
  }
});
menuButton.onclick = menu;

async function start() {
  if (journal.firebase) {
    render();
    try {
      await journal.connect(() => {
        if (journal.firebaseStatus !== 'ready') dlg.close();
        render();
      });
    } catch {
      journal.firebaseStatus = 'error';
      render();
    }
    return;
  }
  render();
  try {
    await journal.load();
  } catch (error) {
    if (location.protocol === 'file:') {
      notice.textContent = '初期データを読み込むには、ローカルのHTTPサーバーから開いてください。';
    } else {
      notice.textContent = error.message;
    }
  }
  render();
  if (journal.shared)
    setInterval(async () => {
      if (document.hidden || dlg.open || journal.busy) return;
      const revision = journal.revision;
      try {
        await journal.load();
        if (revision !== journal.revision && !dlg.open) render();
      } catch {
        notice.textContent = '共有先に接続できません。';
      }
    }, 15000);
}
start();
