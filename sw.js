/* v2612032 · VOY™ 서비스워커 — 앱 설치 + 새 글 알림(웹 푸시) + 아이콘 배지
   데이터는 캐시하지 않고 항상 최신으로 불러옵니다. */
const META = 'voy-meta';
const SW_VER = '2612032';
async function getCount() { const c = await caches.open(META); const r = await c.match('/__badge'); return r ? +(await r.text()) || 0 : 0; }
async function getMode() { try { const c = await caches.open(META); const r = await c.match('/__mode'); return r ? await r.text() : 'sound'; } catch (e) { return 'sound'; } }   // 'quiet' = 소리·진동 없이
async function setCount(n) { const c = await caches.open(META); await c.put('/__badge', new Response(String(n))); }
async function applyBadge(n) {   // 숫자 표시만 담당 (지우기는 앱 화면이 열릴 때 페이지가 처리)
  try { if (n > 0 && self.navigator.setAppBadge) await self.navigator.setAppBadge(n); } catch (e) {}
}
/* ── 안 읽은 새 글 목록 {글번호: 받은 시각} — 글을 열어 읽을 때까지 아이콘 숫자·알림이 남음 (7일 지나면 자동 정리) ── */
async function getJSON(k, d) { try { const c = await caches.open(META); const r = await c.match(k); return r ? JSON.parse(await r.text()) : d; } catch (e) { return d; } }
async function putJSON(k, v) { const c = await caches.open(META); await c.put(k, new Response(JSON.stringify(v))); }
async function getUnread() { const u = await getJSON('/__unread', {}), lim = Date.now() - 7 * 864e5; for (const k in u) if (u[k] < lim) delete u[k]; return u; }
async function syncBadge() {   // 아이콘 숫자 = 안 읽은 새 글 + 참여 안 한 설문
  const n = Object.keys(await getUnread()).length + ((await getJSON('/__surv', 0)) | 0);
  await setCount(n);
  try { if (n > 0) { if (self.navigator.setAppBadge) await self.navigator.setAppBadge(n); } else if (self.navigator.clearAppBadge) await self.navigator.clearAppBadge(); } catch (e) {}
  return n;
}
async function markRead(id) {
  if (!id) return; const u = await getUnread(); delete u[id]; await putJSON('/__unread', u);
  try { (await self.registration.getNotifications({ tag: 'voy-post-' + id })).forEach(n => n.close()); } catch (e) {}
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => new Response(
    '<meta charset="utf-8"><meta name="viewport" content="width=device-width"><div style="font-family:sans-serif;padding:48px 24px;text-align:center"><h3>오프라인 상태입니다</h3><p>인터넷 연결을 확인한 뒤 다시 열어주세요.</p></div>',
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});

/* 새 글 푸시 수신 → 🔔 알림 + 아이콘 배지 숫자 */
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (er) { d = { body: e.data && e.data.text() }; }
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    wins.forEach(w => { try { w.postMessage({ type: 'voy-push', data: d }); } catch (er) {} });   // 앱 화면에 '알림 도착' 알림 (알림 점검 도우미용)
    if (d.test) {   // 알림 점검용 테스트: 앱을 보고 있어도 항상 표시
      await self.registration.showNotification(d.title || '🔔 VOY™ 테스트', { body: d.body || '', icon: 'icons/voy-192.png', badge: 'icons/badge-bell.png', tag: 'voy-test-' + Date.now(), data: { url: d.url || './' } });
      return;
    }
    // 새 글은 앱이 열려 있어도 항상 알림 + 숫자 — 그 글을 열어 읽을 때까지 남음
    const pid = ((d.url || '').match(/post\/(\d+)/) || [])[1];
    if (pid) { const u = await getUnread(); u[pid] = Date.now(); await putJSON('/__unread', u); }
    await syncBadge();
    const quiet = (await getMode()) === 'quiet';
    await self.registration.showNotification(d.title || '🔔 VOY™ 새 글이 올라왔어요', {
      body: d.body || '새 글을 확인해보세요',
      silent: quiet,                          // 조용히: 소리·진동 없이 알림창 + 아이콘 숫자만
      ...(quiet ? {} : { vibrate: [180, 80, 180] }),
      icon: 'icons/voy-192.png',
      badge: 'icons/badge-bell.png',          // 안드로이드 상단 상태표시줄의 종 모양
      tag: (d.url || '').match(/research\/(\d+)/) ? 'voy-survey-' + d.url.match(/research\/(\d+)/)[1]   // 설문 알림: 참여할 때까지 유지 (앱을 열어도 안 닫힘)
        : 'voy-post-' + ((d.url || '').match(/post\/(\d+)/)?.[1] || Date.now()),   // 글마다 다른 태그 → 알림이 쌓여 아이콘 숫자가 1→2→3 증가
      data: { url: d.url || './#/feed' }
    });
  })());
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data && e.notification.data.url || './', self.registration.scope).href;
  e.waitUntil((async () => {
    await markRead(((e.notification.data && e.notification.data.url || '').match(/post\/(\d+)/) || [])[1]); await syncBadge();
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) { if (w.url.startsWith(self.registration.scope)) { await w.focus(); try { await w.navigate(url); } catch (er) {} return; } }
    await self.clients.openWindow(url);
  })());
});

self.addEventListener('message', e => {
  if (e.data && e.data.type === 'ver') { try { e.source && e.source.postMessage({ type: 'sw-ver', v: SW_VER }); } catch (er) {} return; }
  // 화면(페이지)이 직접 아이콘 배지를 지우므로 여기서는 카운트만 초기화
  // 참여 안 한 설문 수 갱신 (아이콘 숫자 = 새 글 + 설문)
  // 화면이 알려주는 상태: 참여 안 한 설문 수(keep) — 새 글 숫자는 지우지 않음 (읽은 글만 빠짐)
  if (e.data && (e.data.type === 'survey-count' || e.data.type === 'clear-badge' || e.data.type === 'sync')) e.waitUntil((async () => {
    await putJSON('/__surv', +e.data.keep || 0); await syncBadge();
  })());
  if (e.data && e.data.type === 'read-post') e.waitUntil((async () => { await markRead(String(e.data.id)); await syncBadge(); })());
});
