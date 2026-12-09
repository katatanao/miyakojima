'use strict';

// 画面用の値を作ってテンプレートに反映する。編集中の入力や保存は app.js が扱う。
const journalView = (() => {
  const pages = [
    ['home', 'ホーム', 'M2 11l10-8 10 8 M5 9v12h5v-6h4v6h5V9'],
    ['schedule', '日程', 'M3 5h18v16H3z M3 10h18 M7 2v6 M17 2v6'],
    ['map', '地図', 'M12 22s8-9 8-14A8 8 0 004 8c0 5 8 14 8 14z M15 9a3 3 0 11-6 0 3 3 0 016 0'],
    ['budget', '予算', 'M3 6h17v14H3z M3 6l14-4v4 M15 11h6v5h-6z'],
    ['prep', '準備', 'M5 4h14v18H5z M9 2h6v4H9z M8 13l3 3 5-6']
  ];

  const yen = (value) => value.toLocaleString('ja-JP') + '円';
  // 入力された文字は textContent で渡し、HTMLとして解釈させない。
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
    // 条件表示と繰り返しで要素を差し替えるため、走査対象は先に配列にする。
    for (const node of Array.from(fragment.children)) bind(node, values);
    return fragment;
  }

  function dayLinks(days, day, action = 'day') {
    return days.map(({ date, title }, index) => ({
      date,
      title,
      label: 'Day ' + (index + 1),
      action: [action, index],
      active: action === 'day' && index === day
    }));
  }

  function homeModel(state, day) {
    const { guide } = state;
    const today = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Tokyo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());
    const daysLeft = Math.round((Date.parse(guide.startDate) - Date.parse(today)) / 86400000);
    const checklist = findChecklist(state, '予約・確認')?.items ?? [];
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
      days: dayLinks(guide.days, day, 'schedule')
    };
  }

  function mapModel(state, day) {
    const { guide } = state;
    const stops = state.events[day]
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

  function budgetModel(state) {
    let total = 0;
    let paid = 0;
    const costsByCategory = new Map(budgetCategories.map((category) => [category, { amount: 0, items: [] }]));
    for (const [index, item] of state.budget.entries()) {
      // 実績が0円の場合も入力済みとして扱い、未入力の場合だけ予定額を使う。
      const amount = item.actual ?? item.plan;
      total += amount;
      paid += item.actual ?? 0;

      const category = costsByCategory.get(item.group);
      if (!category) continue;
      category.amount += amount;
      category.items.push({
        ...item,
        action: ['cost', index],
        amounts: '予定 ' + yen(item.plan) + ' ／ 実績 ' + (item.actual === null ? '未入力' : yen(item.actual))
      });
    }

    const groups = [];
    for (const [category, { amount, items }] of costsByCategory) {
      // 費用を追加するボタンの直前には、空でも「その他」を表示する。
      if (items.length || category === 'その他') {
        groups.push({ label: category + '　' + yen(amount), items, empty: !items.length });
      }
    }
    const booked = costsByCategory.get('パック').amount;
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
      paid: yen(paid)
    };
  }

  function preparationModel(state) {
    const groups = state.lists.map(({ name, items }) => ({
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

  function scheduleModel(state, day) {
    const { guide } = state;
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
      events: state.events[day].map((event) => ({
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
    book: (state) => ({
      empty: state.reservations.length === 0,
      items: state.reservations.map((reservation) => ({
        ...reservation,
        url: httpUrl(reservation.url),
        action: ['reserve', reservation.id]
      }))
    }),
    prep: preparationModel,
    memory: (state, day) => ({
      date: state.guide.days[day].date,
      note: state.mem[day].note || 'この日覚えておきたいことを、一言から。'
    })
  };

  // 同じページでも、日を選ぶ必要がある画面だけタブを表示する。
  function renderPage(state, page, day) {
    const content = document.createDocumentFragment();
    if (['schedule', 'map', 'memory'].includes(page)) {
      content.append(view('tabs', { days: dayLinks(state.guide.days, day) }));
    }
    content.append(view(page, models[page](state, day)));
    return content;
  }

  function renderNavigation(page) {
    return pages.map(([id, label, icon]) => view('nav-item', { label, icon, active: page === id, action: ['go', id] }));
  }

  function menuItems() {
    const destinations = [
      ...pages,
      ['book', '予約一覧', 'M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4V6zm10 2v1m0 3v1m0 3v1'],
      ['memory', '旅の記録', 'M6 4h14v16H6V4zM4 8h4M4 12h4M4 16h4m3-7h6m-6 5h6']
    ];
    return destinations.map(([id, label, icon]) => ({
      label,
      icon,
      action: ['go', id]
    }));
  }

  return { template: view, renderPage, renderNavigation, menuItems };
})();
