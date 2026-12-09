'use strict';

const app = document.querySelector('#app');
const dlg = document.querySelector('#dlg');
const nav = document.querySelector('#nav');
const notice = document.querySelector('#notice');
const syncNotice = document.querySelector('#sync-notice');
const dialogTitle = document.querySelector('#dialog-title');
const dialogNotice = document.querySelector('#dialog-notice');
const dialogContent = document.querySelector('#dialog-content');
const menuButton = document.querySelector('#menu');
const reservationStatuses = [
  '店舗未定',
  '未予約',
  '実施決定・未予約',
  '予約済み',
  'キャンセル'
];
let page = 'home';
let day = 0;
let dialogRevision = 0;

const firebaseMessages = {
  loading: '共有データに接続しています…',
  empty: 'Firebaseにしおりのデータを登録してください。',
  denied: 'このアカウントには共有データを開く権限がありません。',
  invalid: '共有データの形式を確認してください。',
  error: '共有先に接続できません。接続を確認してページを開き直してください。'
};

function render() {
  const ready = Boolean(journal.state) && (!journal.firebase || journal.firebaseStatus === 'ready');
  nav.hidden = !ready;
  menuButton.hidden = !ready;
  syncNotice.textContent = ready && journal.firebase && !journal.connected
    ? '共有先に再接続しています。保存は接続後にできます。'
    : '';
  if (ready) {
    app.replaceChildren(journalView.renderPage(journal.state, page, day));
    nav.replaceChildren(...journalView.renderNavigation(page));
    return;
  }

  nav.replaceChildren();
  if (!journal.firebase) {
    app.replaceChildren();
  } else if (journal.firebaseStatus === 'signed-out') {
    app.replaceChildren(journalView.template('firebase-login'));
  } else {
    app.replaceChildren(journalView.template('firebase-status', {
      message: firebaseMessages[journal.firebaseStatus],
      signOut: journal.signedIn
    }));
  }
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
  // 開いた時点の更新番号を使い、編集途中に別端末が保存したデータの上書きを防ぐ。
  dialogRevision = journal.revision;
  dialogNotice.textContent = '';
  dlg.classList.toggle('contents-dialog', template === 'menu-view');
  dialogTitle.textContent = title;
  dialogContent.replaceChildren(journalView.template(template, values));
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
    if (input.name && input.name in values && input.type !== 'checkbox') {
      input.value = values[input.name] ?? '';
    }
  }
  form.onsubmit = async (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    if (data.name !== undefined) {
      data.name = data.name.trim();
      if (!data.name) {
        alert('項目名を入力してください。');
        return;
      }
    }
    await save(data);
  };
}

function showNotice(message) {
  const target = dlg.open ? dialogNotice : notice;
  target.textContent = message;
}

function readOptionalLink(value, label) {
  const enteredUrl = value.trim();
  if (!enteredUrl) return '';
  const url = httpUrl(enteredUrl);
  if (url) return url;
  showNotice(`${label}には http:// または https:// のURLを入力してください。`);
  return null;
}

async function change(edit, expectedRevision = dlg.open ? dialogRevision : journal.revision) {
  if (journal.busy) return;
  const submit = dlg.querySelector('form button[type="submit"]');
  if (submit) submit.disabled = true;
  try {
    await journal.update(edit, expectedRevision);
    dlg.close();
    render();
    notice.textContent = '保存しました。';
  } catch (error) {
    // 共有への保存に失敗した場合は、内容を確認できるよう入力フォームを残す。
    if (!journal.firebase) dlg.close();
    render();
    const message =
      error.name === 'QuotaExceededError'
        ? 'この端末の保存容量が不足しています。'
        : error.message;
    showNotice(message);
  } finally {
    if (submit) submit.disabled = false;
  }
}

function updateEntry(items, id, entry) {
  if (id === undefined) {
    items.push(entry);
    return;
  }
  const index = items.findIndex((item) => item.id === id);
  if (index >= 0) items[index] = entry;
}

function editEvent(id) {
  const selectedDay = day;
  const event = journal.state.events[selectedDay].find((item) => item.id === id);
  if (id && !event) return;
  editForm(
    id ? '予定の詳細' : '予定を追加',
    'event-form',
    {
      time: '12:00',
      ...event,
      map: mapSearchUrl(event?.place),
      remove: id && ['deleteEvent', id]
    },
    (data) =>
      change((state) => {
        const events = state.events[selectedDay];
        const entry = {
          id: id || 'e' + Date.now(),
          time: data.time,
          name: data.name,
          place: data.place.trim(),
          note: data.note
        };
        updateEntry(events, id, entry);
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
      const url = readOptionalLink(data.url, '予約先リンク');
      if (url === null) return;
      if (!reservationStatuses.includes(data.status)) {
        showNotice('予約状況を選択してください。');
        return;
      }
      return change((state) => {
        const entry = {
          id: id || crypto.randomUUID(),
          name: data.name,
          status: data.status,
          url,
          note: data.note
        };
        updateEntry(state.reservations, id, entry);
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
      const url = readOptionalLink(data.url, '公式URL');
      if (url === null) return;
      if (!days.some((option) => option.value === data.day)) {
        showNotice('表示日を選択してください。');
        return;
      }

      return change((state) => {
        const places = state.guide.places;
        const entry = {
          id: id || crypto.randomUUID(),
          name: data.name,
          day: Number(data.day),
          url,
          note: data.note
        };
        updateEntry(places, id, entry);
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
          name: data.name,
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
      if (item) {
        const current = items.find((entry) => entry.id === id);
        if (current) current.name = data.name;
      } else {
        items.push({ id: crypto.randomUUID(), name: data.name, checked: false });
      }
    })
  );
}

function editMemory() {
  const selectedDay = day;
  editForm('思い出を編集', 'memory-form', journal.state.mem[selectedDay], (data) => {
    return change((state) => {
      state.mem[selectedDay] = { note: data.note };
    });
  });
}

function editBudgetLimits() {
  editForm('目標・上限', 'limit-form', journal.state, (data) => {
    const target = Number(data.target);
    const limit = Number(data.limit);
    if (limit < target) {
      alert('上限は目標額以上にしてください。');
      return;
    }
    return change((state) => {
      state.target = target;
      state.limit = limit;
    });
  });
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
  modal('しおりの目次', 'menu-view', {
    items: journalView.menuItems(),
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
    await journal.signIn();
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
    await journal.signOut();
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
        await change((state) => Object.assign(state, normalizeJournal(data.state)), expectedRevision);
      }
    } catch {
      alert('このしおりの控えを選んでください。');
    }
  };
  picker.click();
}
*/

function confirmDeletion(message, edit) {
  if (confirm(message)) return change(edit);
}

// HTML側は操作名と引数を指定し、保存処理はこの一覧から呼び出す。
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
  deletePlace: (id) =>
    confirmDeletion('この施設・観光情報を削除しますか？', (state) => {
      state.guide.places = state.guide.places.filter((place) => place.id !== id);
    }),
  deleteReservation: (id) =>
    confirmDeletion('この予約を削除しますか？', (state) => {
      state.reservations = state.reservations.filter((item) => item.id !== id);
    }),
  limits: editBudgetLimits,
  checkItem: editChecklistItem,
  deleteCheckItem: (group, id) =>
    confirmDeletion('この項目を削除しますか？', (state) => {
      const list = findChecklist(state, group);
      list.items = list.items.filter((item) => item.id !== id);
    }),
  deleteEvent: (id) =>
    confirmDeletion('この予定を削除しますか？', (state) => {
      state.events[day] = state.events[day].filter((event) => event.id !== id);
    }),
  delCost: (index) =>
    confirmDeletion('この費用を削除しますか？', (state) => {
      state.budget.splice(index, 1);
    }),
  memedit: editMemory
};

// 外側で押し始めたときだけ閉じ、モーダル内からのドラッグを閉じる操作と区別する。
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

async function refreshLocalServer() {
  try {
    // ダイアログの編集中は再描画せず、前回の読み込みが終わってから次を予約する。
    if (document.hidden || dlg.open || journal.busy) return;
    const revision = journal.revision;
    await journal.load();
    if (revision !== journal.revision && !dlg.open) render();
  } catch {
    notice.textContent = '共有先に接続できません。';
  } finally {
    setTimeout(refreshLocalServer, 15000);
  }
}

async function start() {
  render();
  if (journal.firebase) {
    await journal.connect(() => {
      if (journal.firebaseStatus !== 'ready') dlg.close();
      render();
    });
    return;
  }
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
  if (journal.shared) setTimeout(refreshLocalServer, 15000);
}
start();
