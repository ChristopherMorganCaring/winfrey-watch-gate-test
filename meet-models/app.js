(() => {
  const tg = window.Telegram?.WebApp;
  const API_BASE = 'https://winfrey-profile-proxy.christophermorgancaring3.workers.dev';
  const PROFILE_API_URL = `${API_BASE}/api/profile`;
  tg?.ready();
  tg?.expand();

  const state = {
    creators: [], drops: [], filter: 'all', query: '', tab: 'explore', saved: loadSaved(),
    trendingOrder: [], trendingLoadedAt: 0, trendingRequest: null,
    tipPurchasedDiamonds: null, pendingTip: null, tipConfirmation: null, tipTotals: Object.create(null),
  };
  const grid = document.querySelector('#drop-grid');
  const featured = document.querySelector('#featured-list');
  const empty = document.querySelector('#empty-state');
  const dialog = document.querySelector('#creator-dialog');
  const toastNode = document.querySelector('#toast');
  let previewObserver = null;
  let toastTimer;
  let billboardTimer = null;
  let billboardExpiryTimer = null;
  const safe = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);

  function loadSaved() {
    try { return new Set(JSON.parse(localStorage.getItem('winfrey:saved-drops') || '[]')); }
    catch { return new Set(); }
  }

  function assetUrl(value) {
    if (!value) return '';
    try {
      const url = new URL(value, location.href);
      return url.protocol === 'https:' || (url.origin === location.origin && !String(value).startsWith('//'))
        ? url.href : '';
    } catch { return ''; }
  }

  function renderBillboard(payload) {
    const region = document.querySelector('#billboard');
    clearTimeout(billboardTimer);
    clearInterval(billboardExpiryTimer);
    region.replaceChildren();
    region.classList.add('hidden');
    if (!payload || !Array.isArray(payload.items) || !payload.items.length) return;
    if (payload.expires_at && Date.parse(payload.expires_at) <= Date.now()) return;
    if (payload.expires_at) {
      billboardExpiryTimer = setInterval(() => {
        if (Date.parse(payload.expires_at) <= Date.now()) {
          clearInterval(billboardExpiryTimer);
          region.classList.add('hidden');
        }
      }, 15000);
    }

    const items = payload.items.filter((item) => item && ['photo', 'video'].includes(item.type) && assetUrl(item.url));
    if (!items.length) return;
    region.classList.remove('hidden');
    const media = document.createElement('div');
    media.className = 'billboard-media';
    const badge = document.createElement('span');
    badge.className = 'billboard-label';
    badge.textContent = 'SPONSORED';
    region.append(media, badge);

    let current = 0;
    const seconds = Math.max(3, Math.min(15, Number(payload.slide_seconds) || 5));
    const show = () => {
      const item = items[current];
      const url = assetUrl(item.url);
      let targetUrl = '';
      try {
        const parsed = new URL(item.target_url);
        if (parsed.protocol === 'https:') targetUrl = parsed.href;
      } catch {}
      region.classList.toggle('billboard-clickable', Boolean(targetUrl));
      let cta = region.querySelector('.billboard-cta');
      if (targetUrl && !cta) {
        cta = document.createElement('span');
        cta.className = 'billboard-cta';
        cta.textContent = 'Open ↗';
        region.append(cta);
      } else if (!targetUrl && cta) {
        cta.remove();
      }
      region.onclick = targetUrl ? (event) => {
        if (event.target.closest('.billboard-label')) return;
        if (/^https:\/\/(t\.me|telegram\.me)\//i.test(targetUrl) && tg?.openTelegramLink) tg.openTelegramLink(targetUrl);
        else if (tg?.openLink) tg.openLink(targetUrl);
        else window.open(targetUrl, '_blank', 'noopener,noreferrer');
      } : null;
      const element = item.type === 'video' ? document.createElement('video') : document.createElement('img');
      element.className = 'billboard-asset';
      if (item.type === 'video') {
        element.src = url;
        element.muted = true;
        element.defaultMuted = true;
        element.playsInline = true;
        element.autoplay = true;
        element.loop = items.length === 1;
        element.setAttribute('muted', '');
        element.setAttribute('playsinline', '');
        element.addEventListener('ended', () => {
          if (items.length > 1) advance();
        }, { once: true });
        element.play().catch(() => {});
        if (items.length > 1) billboardTimer = setTimeout(advance, 15000);
      } else {
        element.src = url;
        element.alt = 'WINFREY sponsored billboard';
        if (items.length > 1) billboardTimer = setTimeout(advance, seconds * 1000);
      }
      media.replaceChildren(element);
    };
    const advance = () => {
      clearTimeout(billboardTimer);
      current = (current + 1) % items.length;
      show();
    };
    show();
  }

  async function loadBillboard() {
    try {
      const apiUrl = `https://api.github.com/repos/ChristopherMorganCaring/winfrey-watch-gate-test/contents/meet-models/data/billboard.json?ref=main&_=${Date.now()}`;
      let payload;
      try {
        const response = await fetch(apiUrl, { cache: 'no-store', headers: { Accept: 'application/vnd.github+json' } });
        if (!response.ok) throw new Error('GitHub billboard feed unavailable');
        const file = await response.json();
        const binary = atob(String(file.content || '').replace(/\s/g, ''));
        const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
        payload = JSON.parse(new TextDecoder().decode(bytes));
      } catch {
        const response = await fetch(`./data/billboard.json?v=${Date.now()}`, { cache: 'no-store' });
        if (!response.ok) throw new Error('No active billboard');
        payload = await response.json();
      }
      renderBillboard(payload);
    } catch {
      renderBillboard(null);
    }
  }

  async function publicDropId(creatorId, contentCode) {
    const input = new TextEncoder().encode(`${creatorId}:${contentCode}`);
    const digest = await crypto.subtle.digest('SHA-256', input);
    return [...new Uint8Array(digest)].slice(0, 8).map((value) => value.toString(16).padStart(2, '0')).join('');
  }

  async function shareUrl(creatorId, shareId) {
    const url = new URL(location.href);
    url.search = '';
    url.hash = '';
    const creator = state.creators.find((person) => String(person.id) === String(creatorId));
    const creatorSlug = creator?.username || String(creator?.name || creatorId)
      .toLowerCase().trim().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
    url.searchParams.set('creator', creatorSlug || String(creatorId));
    if (shareId) url.searchParams.set('item', shareId);
    return url.href;
  }

  async function copyLink(creatorId, shareId) {
    const url = await shareUrl(creatorId, shareId);
    try {
      await navigator.clipboard.writeText(url);
      toast('Link copied.');
    } catch {
      window.prompt('Copy this WINFREY link:', url);
    }
  }

  function openPurchase(contentCode) {
    if (!/^[A-Za-z0-9_-]{1,48}$/.test(contentCode)) {
      toast('This drop is unavailable.');
      return;
    }
    try { sessionStorage.setItem('winfrey:scroll', String(window.scrollY)); } catch {}
    const url = `https://t.me/WinfreyBot?start=buy_${encodeURIComponent(contentCode)}`;
    if (tg?.openTelegramLink) tg.openTelegramLink(url);
    else window.location.href = url;
  }

  function openBotAccount() {
    if (tg?.openTelegramLink) tg.openTelegramLink('https://t.me/WinfreyBot');
    else window.location.href = 'https://t.me/WinfreyBot';
  }

  function priceLabel(item) {
    const price = Number(item.price_usd || 0);
    if (price <= 0) return 'FREE';
    const diamonds = Number.isFinite(Number(item.price_diamonds))
      ? Number(item.price_diamonds) : Math.ceil(price * 20);
    return `💎 ${diamonds.toLocaleString()}`;
  }

  function allDrops() {
    return state.creators.flatMap((creator) =>
      (Array.isArray(creator.items) ? creator.items : []).map((item) => ({ ...item, creator })));
  }

  function filteredDrops() {
    let drops = state.drops;
    if (state.tab === 'saved') drops = drops.filter((drop) => state.saved.has(drop.content_code));
    if (state.tab === 'trending') {
      const order = new Map(state.trendingOrder.map((shareId, index) => [shareId, index]));
      drops = drops.filter((drop) => order.has(drop.share_id))
        .sort((a, b) => order.get(a.share_id) - order.get(b.share_id));
    }
    if (state.filter === 'bundle') drops = drops.filter((drop) => drop.content_type === 'bundle');
    if (state.filter === 'video') drops = drops.filter((drop) => drop.content_type !== 'bundle' && drop.preview_media_type === 'video');
    if (state.filter === 'photo') drops = drops.filter((drop) => drop.content_type !== 'bundle' && drop.preview_media_type === 'photo');
    if (state.filter === 'vip') drops = drops.filter((drop) =>
      (drop.creator.tags || []).some((tag) => String(tag).toLowerCase().includes('vip')));
    if (state.filter === 'verified') drops = drops.filter((drop) => drop.creator.verified);
    const query = state.query.trim().toLowerCase();
    if (query) drops = drops.filter((drop) =>
      `${drop.title || ''} ${drop.description || ''} ${drop.creator.name || ''} ${(drop.creator.tags || []).join(' ')}`
        .toLowerCase().includes(query));
    return drops;
  }

  function getVisitorId() {
    try {
      const stored = localStorage.getItem('winfrey:visitor-id');
      if (stored && /^[0-9a-f-]{30,40}$/i.test(stored)) return stored;
      const value = window.crypto?.randomUUID?.();
      if (!value) return '';
      localStorage.setItem('winfrey:visitor-id', value);
      return value;
    } catch { return ''; }
  }

  function trackDropEvent(shareId, eventType = 'click') {
    const visitorId = getVisitorId();
    if (!/^[0-9a-f]{16}$/.test(String(shareId || '')) || !visitorId) return;
    fetch(`${API_BASE}/api/drop-event`, {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({ share_id: shareId, visitor_id: visitorId, event_type: eventType }),
      keepalive: true,
    }).catch(() => {});
  }

  async function loadTrending(force = false) {
    if (!force && Date.now() - state.trendingLoadedAt < 60_000 && state.trendingLoadedAt) return;
    if (state.trendingRequest) return state.trendingRequest;
    state.trendingRequest = (async () => {
      try {
        const response = await fetch(`${API_BASE}/api/trending`, {
          mode: 'cors', credentials: 'omit', cache: 'no-store',
        });
        const payload = await response.json();
        if (!response.ok) throw new Error('Trending is unavailable.');
        state.trendingOrder = Array.isArray(payload.items) ? payload.items : [];
        state.trendingLoadedAt = Date.now();
      } catch {
        state.trendingOrder = [];
      } finally {
        state.trendingRequest = null;
        if (state.tab === 'trending') render();
      }
    })();
    return state.trendingRequest;
  }

  function previewMarkup(drop, featuredCard = false) {
    if (drop.content_type === 'bundle' && Array.isArray(drop.bundle_previews) && drop.bundle_previews.length) {
      const slides = drop.bundle_previews.map((item, index) => {
        const url = assetUrl(item.preview_url);
        const image = url
          ? `<img class="drop-preview bundle-slide-image" src="${safe(url)}" alt="Blurred bundle item ${index + 1}" loading="lazy" draggable="false" />`
          : '<div class="media-placeholder bundle-slide-image" aria-label="Preview unavailable"><span>✦</span></div>';
        const duration = item.media_type === 'video' && Number(item.duration_seconds) > 0
          ? `<span class="media-duration bundle-slide-duration">▶ ${formatDuration(item.duration_seconds)}</span>` : '';
        return `<div class="bundle-preview-slide">${image}${duration}</div>`;
      }).join('');
      return `<div class="bundle-preview-carousel" aria-label="Swipe to preview bundle items">${slides}</div><span class="bundle-preview-count" data-bundle-position>1/${drop.bundle_previews.length}</span>`;
    }
    const url = assetUrl(drop.preview_url);
    if (!url) return '<div class="media-placeholder" aria-label="Preview unavailable"><span>✦</span></div>';
    if (drop.preview_media_type === 'video') {
      return `<video class="drop-preview" src="${safe(url)}" muted playsinline loop autoplay preload="metadata" aria-label="Video preview for ${safe(drop.title || 'creator drop')}"></video>`;
    }
    return `<img class="drop-preview" src="${safe(url)}" alt="Preview for ${safe(drop.title || 'creator drop')}" loading="lazy" />`;
  }

  function formatDuration(value) {
    const seconds = Math.max(0, Math.floor(Number(value) || 0));
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainder = seconds % 60;
    return hours
      ? `${hours}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
      : `${minutes}:${String(remainder).padStart(2, '0')}`;
  }

  function creatorButton(creator, extraClass = '') {
    return `<button class="creator-link ${extraClass}" data-profile-id="${safe(creator.id)}">${safe(creator.name)}${creator.verified ? '<span class="verified" aria-label="Verified">✓</span>' : ''}</button>`;
  }

  async function loadTipTotals() {
    try {
      const response = await fetch(`${API_BASE}/api/tip-stats`, {
        method: 'GET', mode: 'cors', credentials: 'omit', cache: 'no-store',
      });
      if (!response.ok) return;
      const payload = await response.json();
      if (payload?.totals && typeof payload.totals === 'object') state.tipTotals = payload.totals;
    } catch {}
  }

  function formatTipTotal(shareId) {
    return Number(state.tipTotals[shareId] || 0).toLocaleString();
  }

  function refreshVisibleTipTotals(shareId) {
    const total = formatTipTotal(shareId);
    document.querySelectorAll('[data-tip-total-share]').forEach((node) => {
      if (node.dataset.tipTotalShare === shareId) {
        node.textContent = `💎 ${total}`;
        node.title = `${total} Diamonds tipped on this drop`;
        node.setAttribute('aria-label', `${total} Diamonds tipped on this drop`);
      }
    });
  }

  function dropCard(drop, featuredCard = false) {
    const creator = drop.creator;
    const code = safe(drop.content_code || '');
    const saved = state.saved.has(drop.content_code);
    return `<article class="drop-card${featuredCard ? ' featured-card' : ''}" data-content-code="${code}">
      <div class="drop-media${drop.content_type === 'bundle' ? ' is-expandable-bundle' : ''}" data-track-share="${safe(drop.share_id || '')}" ${drop.content_type === 'bundle' ? `data-open-bundle="${code}"` : ''}>
        ${previewMarkup(drop, featuredCard)}
        ${featuredCard ? '<span class="drop-badge">✦ FEATURED</span>' : ''}
        ${drop.content_type === 'bundle' ? `<span class="bundle-badge">📦 BUNDLE · ${Number(drop.bundle_count || 0)} ITEMS</span>` : ''}
        ${drop.content_type !== 'bundle' && drop.media_type === 'video' && Number(drop.duration_seconds) > 0 ? `<span class="media-duration">${formatDuration(drop.duration_seconds)}</span>` : ''}
        <button class="save-button${saved ? ' is-saved' : ''}" data-save-code="${code}" data-track-share="${safe(drop.share_id || '')}" data-track-event="save" aria-label="${saved ? 'Remove saved drop' : 'Save drop'}" aria-pressed="${saved}">${saved ? '♥' : '♡'}</button>
      </div>
      <div class="drop-body">
        <div class="drop-creator-row">
          ${creatorButton(creator)}
          <button class="share-button" data-share-creator="${safe(creator.id)}" aria-label="Copy creator link">↗</button>
        </div>
        <h3 class="drop-title" data-track-share="${safe(drop.share_id || '')}">${safe(drop.title || 'Private drop')}</h3>
        ${drop.content_type === 'bundle' ? `<p class="bundle-description">Includes ${Number(drop.bundle_count || 0)} photos/videos</p>` : ''}
        ${drop.description ? `<p class="drop-description">${safe(drop.description)}</p>` : ''}
        <div class="drop-actions">
          <button class="buy-button" data-buy-code="${code}" data-track-share="${safe(drop.share_id || '')}">${safe(priceLabel(drop))}<span>Unlock</span></button>
          <button class="tip-button" data-tip-share="${safe(drop.share_id || '')}" data-tip-title="${safe(drop.title || 'this drop')}" data-tip-creator="${safe(creator.name || 'creator')}">Tip</button>
          <span class="tip-total" data-tip-total-share="${safe(drop.share_id || '')}" title="${formatTipTotal(drop.share_id || '')} Diamonds tipped on this drop" aria-label="${formatTipTotal(drop.share_id || '')} Diamonds tipped on this drop">💎 ${formatTipTotal(drop.share_id || '')}</span>
        </div>
      </div>
    </article>`;
  }

  function featuredDrops() {
    return state.drops.filter((drop) => drop.creator.featured);
  }

  function bundleSlideMarkup(item, index, expanded = false) {
    const url = assetUrl(item.preview_url);
    const image = url
      ? `<img class="drop-preview bundle-slide-image${expanded ? ' bundle-expanded-image' : ''}" src="${safe(url)}" alt="Blurred bundle item ${index + 1}" loading="lazy" draggable="false" />`
      : '<div class="media-placeholder bundle-slide-image" aria-label="Preview unavailable"><span>✦</span></div>';
    const duration = item.media_type === 'video' && Number(item.duration_seconds) > 0
      ? `<span class="media-duration bundle-slide-duration">▶ ${formatDuration(item.duration_seconds)}</span>` : '';
    return `<div class="bundle-preview-slide">${image}${duration}</div>`;
  }

  function openBundlePreview(drop) {
    const dialog = document.querySelector('#bundle-dialog');
    const slides = Array.isArray(drop.bundle_previews) ? drop.bundle_previews : [];
    if (!slides.length) return;
    const track = document.querySelector('#bundle-modal-track');
    track.innerHTML = slides.map((item, index) => bundleSlideMarkup(item, index, true)).join('');
    document.querySelector('#bundle-modal-title').textContent = drop.title || 'Bundle';
    const counter = document.querySelector('#bundle-modal-count');
    counter.textContent = `1/${slides.length}`;
    track.scrollLeft = 0;
    track.onscroll = () => {
      const index = Math.min(slides.length, Math.round(track.scrollLeft / Math.max(1, track.clientWidth)) + 1);
      counter.textContent = `${index}/${slides.length}`;
    };
    setupBundlePointerSwipe(track);
    dialog.showModal();
  }

  let suppressBundleOpenUntil = 0;
  function setupBundlePointerSwipe(root = document) {
    root.querySelectorAll('.bundle-preview-carousel, .bundle-modal-track').forEach((track) => {
      if (track.dataset.mouseSwipeReady) return;
      track.dataset.mouseSwipeReady = 'true';
      let startX = 0;
      let startScrollLeft = 0;
      let dragging = false;
      let moved = false;
      track.addEventListener('pointerdown', (event) => {
        if (event.pointerType !== 'mouse' || event.button !== 0) return;
        startX = event.clientX;
        startScrollLeft = track.scrollLeft;
        dragging = true;
        moved = false;
        track.classList.add('is-mouse-dragging');
        track.setPointerCapture(event.pointerId);
      });
      track.addEventListener('pointermove', (event) => {
        if (!dragging) return;
        const delta = event.clientX - startX;
        if (Math.abs(delta) > 4) moved = true;
        if (moved) {
          event.preventDefault();
          track.scrollLeft = startScrollLeft - delta;
        }
      });
      const stopDrag = () => {
        if (!dragging) return;
        dragging = false;
        track.classList.remove('is-mouse-dragging');
        if (moved) suppressBundleOpenUntil = Date.now() + 350;
      };
      track.addEventListener('pointerup', stopDrag);
      track.addEventListener('pointercancel', stopDrag);
      track.addEventListener('lostpointercapture', stopDrag);
    });
  }

  function moveBundleSlide(direction) {
    const track = document.querySelector('#bundle-modal-track');
    track?.scrollBy({ left: direction * Math.max(1, track.clientWidth), behavior: 'smooth' });
  }

  function render() {
    const isProfile = state.tab === 'profile';
    document.querySelector('#main-content').classList.toggle('hidden', isProfile);
    document.querySelector('#profile-screen').classList.toggle('hidden', !isProfile);
    document.querySelectorAll('.nav-item').forEach((button) =>
      button.classList.toggle('active', button.dataset.tab === state.tab));
    document.querySelector('#open-profile').classList.toggle('active', isProfile);

    const titles = {
      explore: ['EXPLORE WINFREY', 'Latest drops'],
      trending: ['MOST EXPLORED', 'Trending this week'],
      saved: ['YOUR COLLECTION', 'Saved drops'],
    };
    const title = titles[state.tab] || titles.explore;
    document.querySelector('#feed-eyebrow').textContent = title[0];
    document.querySelector('#feed-title').textContent = title[1];

    const visible = filteredDrops();
    grid.innerHTML = visible.map((drop) => dropCard(drop)).join('');
    document.querySelector('#result-count').textContent = visible.length
      ? `${visible.length} drop${visible.length === 1 ? '' : 's'}` : '';

    const highlights = featuredDrops();
    featured.innerHTML = highlights.map((drop) => dropCard(drop, true)).join('');
    setupBundlePointerSwipe(document);
    document.querySelector('#featured-section').classList.toggle(
      'hidden', !highlights.length || state.tab !== 'explore' || Boolean(state.query) || state.filter !== 'all');

    const hasSearch = Boolean(state.query.trim());
    const noResults = !visible.length;
    empty.classList.toggle('hidden', !noResults);
    grid.classList.toggle('hidden', noResults);
    if (state.tab === 'trending' && !hasSearch && state.filter === 'all' && !visible.length) {
      document.querySelector('#empty-title').textContent = 'Trending is warming up';
      document.querySelector('#empty-copy').textContent = 'Drops people are exploring will appear here.';
    } else if (state.tab === 'saved' && !visible.length) {
      document.querySelector('#empty-title').textContent = 'Your saved drops will be here';
      document.querySelector('#empty-copy').textContent = 'Tap the heart on a drop to keep it close.';
    } else if (state.filter === 'bundle' && !visible.length) {
      document.querySelector('#empty-title').textContent = 'No bundles available yet';
      document.querySelector('#empty-copy').textContent = 'Creator bundles will appear here when they’re published.';
    } else if (hasSearch || state.filter !== 'all') {
      document.querySelector('#empty-title').textContent = 'No matching drops';
      document.querySelector('#empty-copy').textContent = 'Try another search or filter.';
    } else {
      document.querySelector('#empty-title').textContent = 'New drops are on the way';
      document.querySelector('#empty-copy').textContent = 'Creator previews will appear here as they’re published.';
    }
    activatePreviewPlayback(document);
  }

  async function loadAccountProfile() {
    const loading = document.querySelector('#profile-loading');
    const content = document.querySelector('#profile-content');
    const error = document.querySelector('#profile-error');
    loading.classList.remove('hidden');
    content.classList.add('hidden');
    error.classList.add('hidden');
    if (!tg?.initData) {
      loading.classList.add('hidden');
      error.replaceChildren(document.createTextNode('Open WINFREY from the bot’s Menu button to see your account details.'));
      error.classList.remove('hidden');
      return;
    }
    try {
      let profile;
      let lastError;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          const response = await fetch(PROFILE_API_URL, {
            method: 'POST',
            mode: 'cors',
            credentials: 'omit',
            headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
            body: JSON.stringify({ init_data: tg.initData }),
            cache: 'no-store',
          });
          profile = await response.json();
          if (!response.ok) throw new Error(profile.error || 'Your profile is unavailable right now.');
          lastError = null;
          break;
        } catch (requestError) {
          lastError = requestError;
          // Retry transient WebView/network failures. A server response such as
          // invalid or expired Telegram data should be shown immediately.
          if (!(requestError instanceof TypeError) || attempt === 2) break;
          await new Promise((resolve) => window.setTimeout(resolve, 800 * (attempt + 1)));
        }
      }
      if (lastError) throw lastError;
      const isCreator = Boolean(profile.is_approved_creator && profile.creator_stats);
      state.tipPurchasedDiamonds = Number(profile.purchased_diamonds || 0);
      const creatorStats = profile.creator_stats || {};
      document.querySelector('#account-first-name').textContent = isCreator
        ? 'CREATOR ACCOUNT' : (profile.first_name || 'WINFREY member');
      document.querySelector('#account-leaderboard-name').textContent = isCreator
        ? (creatorStats.name || 'Creator') : (profile.leaderboard_name || 'WINFREY member');
      document.querySelector('#account-telegram-username').textContent = isCreator
        ? (creatorStats.username ? `@${creatorStats.username}` : 'WINFREY creator')
        : (profile.telegram_username ? `@${profile.telegram_username}` : 'Telegram username not set');
      document.querySelector('#account-balance').classList.toggle('hidden', isCreator);
      document.querySelector('#tier-panel').classList.toggle('hidden', isCreator);
      document.querySelector('#creator-overview').classList.toggle('hidden', !isCreator);
      document.querySelector('#account-diamonds').textContent = Number(profile.diamonds || 0).toLocaleString();
      document.querySelector('#account-spent').textContent = `${Number(profile.diamonds_spent || 0).toLocaleString()} Diamonds spent`;
      document.querySelector('#account-referral-link').textContent = profile.referral_link || '';
      document.querySelector('#copy-referral-link').dataset.link = profile.referral_link || '';
      const welcomeSetupButton = document.querySelector('#creator-welcome-setup');
      welcomeSetupButton.classList.toggle('hidden', !isCreator);
      welcomeSetupButton.dataset.link = creatorStats.welcome_setup_link || '';
      const referralCard = document.querySelector('.referral-card');
      referralCard.querySelector('.eyebrow').textContent = isCreator
        ? 'YOUR CREATOR LINK' : 'INVITE FRIENDS & EARN';
      referralCard.querySelector('h2').textContent = isCreator
        ? 'Your creator link' : 'Your referral link';
      referralCard.querySelector('p').textContent = isCreator
        ? 'Share this link to open your creator page and grow your community.'
        : 'Share your link so friends can join WINFREY.';
      document.querySelector('#pending-referrals-count').textContent = Number(profile.pending_referrals || 0).toLocaleString();
      document.querySelector('#verified-referrals-count').textContent = Number(profile.verified_referrals || 0).toLocaleString();
      document.querySelector('#pending-referrals-label').textContent = isCreator ? 'Pending direct referrals' : 'Pending referrals';
      document.querySelector('#verified-referrals-label').textContent = isCreator ? 'Verified direct referrals' : 'Verified referrals';
      if (isCreator) {
        const money = (amount) => Number(amount || 0).toLocaleString(undefined, {
          style: 'currency', currency: 'USD', minimumFractionDigits: 3, maximumFractionDigits: 3,
        });
        document.querySelector('#creator-total-earned').textContent = money(creatorStats.total_earned);
        document.querySelector('#creator-unpaid').textContent = money(creatorStats.unpaid);
        document.querySelector('#creator-paid-out').textContent = money(creatorStats.paid_out);
        document.querySelector('#creator-tip-total').textContent = `💎 ${Number(creatorStats.total_tips_diamonds || 0).toLocaleString()}`;
        document.querySelector('#creator-sales-total').textContent = Number(creatorStats.completed_sales || 0).toLocaleString();
        document.querySelector('#creator-sales-week').textContent = Number(creatorStats.sales_last_7d || 0).toLocaleString();
      }

      const avatar = document.querySelector('#account-avatar-image');
      const avatarUrl = assetUrl(isCreator ? creatorStats.photo_url : profile.photo_url) || assetUrl(profile.photo_url);
      avatar.classList.toggle('hidden', !avatarUrl);
      document.querySelector('#account-avatar-fallback').classList.toggle('hidden', Boolean(avatarUrl));
      if (avatarUrl) avatar.src = avatarUrl;
      else avatar.removeAttribute('src');

      const tiers = Array.isArray(profile.tiers) ? profile.tiers : [];
      const spent = Number(profile.diamonds_spent || 0);
      document.querySelector('#account-current-tier').textContent = profile.current_tier || 'No tier yet';
      document.querySelector('#account-tier-grid').innerHTML = tiers.map((tier) => {
        const reached = spent >= Number(tier.diamonds);
        const current = profile.current_tier === tier.name;
        return `<div class="tier-item${reached ? ' reached' : ''}${current ? ' current' : ''}"><strong>${safe(tier.name)}</strong><span>${Number(tier.diamonds).toLocaleString()} 💎</span></div>`;
      }).join('');
      const next = profile.next_tier;
      document.querySelector('#account-next-tier').textContent = next
        ? `${Math.max(0, Number(next.diamonds) - spent).toLocaleString()} more Diamonds spent to reach ${next.name}`
        : 'You reached the highest tier.';
      const previous = profile.current_tier
        ? Number(tiers.find((tier) => tier.name === profile.current_tier)?.diamonds || 0) : 0;
      const progress = next
        ? Math.max(0, Math.min(100, ((spent - previous) / (Number(next.diamonds) - previous)) * 100))
        : 100;
      document.querySelector('#account-tier-progress').style.width = `${progress}%`;
      loading.classList.add('hidden');
      error.classList.add('hidden');
      content.classList.remove('hidden');
    } catch (profileError) {
      loading.classList.add('hidden');
      error.replaceChildren(document.createTextNode(
        profileError instanceof TypeError
          ? 'Couldn’t reach your profile. Check your connection and try again.'
          : (profileError.message || 'Your profile is unavailable right now.')
      ));
      if (profileError instanceof TypeError) {
        const retry = document.createElement('button');
        retry.className = 'profile-retry-button';
        retry.type = 'button';
        retry.textContent = 'Try again';
        retry.addEventListener('click', loadAccountProfile, { once: true });
        error.append(' ', retry);
      }
      error.classList.remove('hidden');
    }
  }

  async function loadTransactionHistory() {
    const loading = document.querySelector('#transaction-history-loading');
    const error = document.querySelector('#transaction-history-error');
    const empty = document.querySelector('#transaction-history-empty');
    const list = document.querySelector('#transaction-history-list');
    loading.classList.remove('hidden');
    error.classList.add('hidden');
    empty.classList.add('hidden');
    list.replaceChildren();
    if (!tg?.initData) {
      loading.classList.add('hidden');
      error.textContent = 'Open WINFREY from Telegram to verify your account.';
      error.classList.remove('hidden');
      return;
    }
    try {
      const response = await fetch(PROFILE_API_URL, {
        method: 'POST', mode: 'cors', credentials: 'omit',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({ init_data: tg.initData, include_transactions: true }), cache: 'no-store',
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Transaction history is unavailable.');
      loading.classList.add('hidden');
      if (!Array.isArray(payload.transactions)) throw new Error('Transaction history isn’t available yet. Please reopen WINFREY after the bot update finishes deploying.');
      const items = payload.transactions;
      if (!items.length) {
        empty.classList.remove('hidden');
        return;
      }
      const isCreator = Boolean(document.querySelector('#creator-overview')?.classList.contains('hidden') === false);
      const money = (value) => Number(value || 0).toLocaleString(undefined, {
        style: 'currency', currency: 'USD', minimumFractionDigits: isCreator ? 3 : 2,
        maximumFractionDigits: isCreator ? 3 : 2,
      });
      const timeLabel = (value) => {
        const raw = String(value || '');
        const date = new Date(/(?:Z|[+-]\d\d:\d\d)$/.test(raw) ? raw : `${raw.replace(' ', 'T')}Z`);
        if (Number.isNaN(date.getTime())) return raw;
        return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date);
      };
      list.innerHTML = items.map((item) => {
        const title = safe(item.title || 'WINFREY transaction');
        const diamonds = Number(item.diamonds || 0);
        let description;
        if (isCreator) {
          description = item.kind === 'tip_received'
            ? `${safe(item.counterparty || 'WINFREY member')} ${item.status === 'approved' ? 'tipped you' : 'sent a tip'} 💎 ${diamonds.toLocaleString()}${item.status === 'approved' ? ` +${money(item.amount_usd)}` : ''}`
            : `${safe(item.counterparty || 'WINFREY member')} ${item.status === 'approved' ? 'unlocked' : 'requested'} “${title}”${item.status === 'approved' ? ` +${money(item.amount_usd)}` : ''}`;
        } else if (item.kind === 'content_unlock') {
          description = `Unlocked “${title}” · −💎 ${diamonds.toLocaleString()}`;
        } else if (item.kind === 'tip_sent') {
          description = `Tipped ${safe(item.counterparty || 'creator')} · −💎 ${diamonds.toLocaleString()}`;
        } else if (item.kind === 'diamond_purchase') {
          description = `Added 💎 ${diamonds.toLocaleString()} · ${money(item.amount_usd)}`;
        } else {
          description = `${title} · ${money(item.amount_usd)}`;
        }
        const time = `<time class="transaction-history-time">${safe(timeLabel(item.created_at))}</time>`;
        const status = ({ approved: 'Successful', completed: 'Successful', success: 'Successful', pending: 'Pending', failed: 'Failed', rejected: 'Failed', cancelled: 'Failed' })[String(item.status || '').toLowerCase()] || 'Unknown';
        const statusClass = status.toLowerCase();
        const statusBadge = `<span class="transaction-status transaction-status-${statusClass}">${status}</span>`;
        const txid = `<span class="transaction-history-id">${safe(item.txid)}</span>`;
        if (isCreator) {
          return `<details class="transaction-history-item transaction-history-expandable"><summary class="transaction-history-summary"><span class="transaction-history-description">${description}</span><span class="transaction-history-meta"><span>View details</span>${statusBadge}</span><span class="transaction-history-date">${time}</span></summary><div class="transaction-history-details"><span>Transaction ID</span>${txid}</div></details>`;
        }
        return `<article class="transaction-history-item"><p class="transaction-history-description">${description}</p><div class="transaction-history-meta">${txid}${statusBadge}</div><div class="transaction-history-date">${time}</div></article>`;
      }).join('');
    } catch (historyError) {
      loading.classList.add('hidden');
      error.textContent = historyError.message || 'Transaction history is unavailable.';
      error.classList.remove('hidden');
    }
  }

  async function openTip(shareId, title, creatorName) {
    if (!tg?.initData) {
      toast('Open WINFREY inside Telegram to tip.');
      return;
    }
    const dialogNode = document.querySelector('#tip-dialog');
    dialogNode.dataset.shareId = shareId;
    document.querySelector('#tip-title').textContent = `Tip ${creatorName}`;
    document.querySelector('#tip-drop-name').textContent = title;
    document.querySelector('#tip-status').textContent = '';
    state.tipConfirmation = null;
    document.querySelector('#tip-confirmation').classList.add('hidden');
    document.querySelector('#tip-confirm-send').disabled = false;
    document.querySelector('#tip-custom-amount').value = '';
    document.querySelector('#tip-send-custom').disabled = true;
    document.querySelectorAll('[data-tip-amount]').forEach((button) => { button.disabled = true; });
    document.querySelector('#tip-eligible-balance').textContent = 'Checking purchased Diamonds…';
    if (!dialogNode.open) dialogNode.showModal();

    try {
      const response = await fetch(PROFILE_API_URL, {
        method: 'POST', mode: 'cors', credentials: 'omit',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({ init_data: tg.initData }), cache: 'no-store',
      });
      const profile = await response.json();
      if (!response.ok) throw new Error(profile.error || 'Could not check your tip balance.');
      state.tipPurchasedDiamonds = Number(profile.purchased_diamonds || 0);
      document.querySelector('#tip-eligible-balance').textContent =
        `${state.tipPurchasedDiamonds.toLocaleString()} purchased Diamonds available to tip`;
      document.querySelectorAll('[data-tip-amount]').forEach((button) => {
        button.disabled = state.tipPurchasedDiamonds < Number(button.dataset.tipAmount);
      });
      document.querySelector('#tip-send-custom').disabled = state.tipPurchasedDiamonds < 10;
    } catch (error) {
      document.querySelector('#tip-eligible-balance').textContent =
        error.message || 'Could not check your tip balance. Try again.';
      document.querySelector('#tip-send-custom').disabled = true;
    }
  }

  function requestTipConfirmation(amount) {
    const dialogNode = document.querySelector('#tip-dialog');
    const shareId = dialogNode.dataset.shareId || '';
    const diamonds = Number(amount);
    const status = document.querySelector('#tip-status');
    if (!Number.isInteger(diamonds) || diamonds < 10 || diamonds > 100000) {
      status.textContent = 'Minimum tip is 10 Diamonds. Enter a whole number up to 100,000.';
      return;
    }
    if (state.tipPurchasedDiamonds === null || state.tipPurchasedDiamonds < diamonds) {
      status.textContent = 'You don’t have enough purchased Diamonds for this tip.';
      return;
    }
    state.tipConfirmation = { shareId, diamonds };
    document.querySelector('#tip-confirm-message').textContent =
      `Send 💎 ${diamonds.toLocaleString()} to ${document.querySelector('#tip-title').textContent.replace(/^Tip\s+/, '')} for “${document.querySelector('#tip-drop-name').textContent}”?`;
    document.querySelector('#tip-confirmation').classList.remove('hidden');
    document.querySelector('#tip-confirm-send').disabled = false;
    status.textContent = '';
  }

  async function sendTip(amount) {
    const dialogNode = document.querySelector('#tip-dialog');
    const shareId = dialogNode.dataset.shareId || '';
    const diamonds = Math.floor(Number(amount));
    const status = document.querySelector('#tip-status');
    if (!Number.isFinite(diamonds) || diamonds < 10 || diamonds > 100000) {
      status.textContent = 'Minimum tip is 10 Diamonds. Enter a whole number up to 100,000.';
      return;
    }
    if (!tg?.initData || !/^[0-9a-f]{16}$/.test(shareId)) {
      status.textContent = 'Reopen WINFREY from Telegram and try again.';
      return;
    }
    if (!state.pendingTip || state.pendingTip.shareId !== shareId || state.pendingTip.diamonds !== diamonds) {
      state.pendingTip = { shareId, diamonds, requestId: window.crypto?.randomUUID?.() };
    }
    if (!state.pendingTip.requestId) {
      status.textContent = 'Secure tipping is unavailable in this browser. Reopen WINFREY and try again.';
      return;
    }

    document.querySelectorAll('[data-tip-amount], #tip-send-custom').forEach((button) => { button.disabled = true; });
    document.querySelector('#tip-confirm-send').disabled = true;
    status.textContent = 'Sending tip…';
    try {
      const response = await fetch(`${API_BASE}/api/tip`, {
        method: 'POST', mode: 'cors', credentials: 'omit',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({
          init_data: tg.initData, share_id: shareId, diamonds,
          request_id: state.pendingTip.requestId,
        }),
        cache: 'no-store',
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'The tip could not be sent. Please try again.');
      state.tipPurchasedDiamonds = Number(payload.purchased_diamonds || 0);
      state.tipTotals[shareId] = Number(state.tipTotals[shareId] || 0) + Number(payload.diamonds || diamonds);
      refreshVisibleTipTotals(shareId);
      state.pendingTip = null;
      state.tipConfirmation = null;
      status.textContent = 'Tip sent 😊 Thanks for supporting this creator';
      toast('Tip sent 😊', 'tip-success');
      window.setTimeout(() => { if (dialogNode.open) dialogNode.close(); }, 900);
    } catch (error) {
      status.textContent = error.message || 'The tip could not be sent. Please try again.';
      document.querySelectorAll('[data-tip-amount]').forEach((button) => {
        button.disabled = state.tipPurchasedDiamonds !== null
          && state.tipPurchasedDiamonds < Number(button.dataset.tipAmount);
      });
      document.querySelector('#tip-send-custom').disabled = state.tipPurchasedDiamonds === null
        || state.tipPurchasedDiamonds < 10;
      document.querySelector('#tip-confirmation').classList.add('hidden');
    }
  }

  function showProfile(creator) {
    dialog.dataset.creatorId = String(creator.id);
    const drops = state.drops.filter((drop) => String(drop.creator.id) === String(creator.id));
    const image = assetUrl(creator.preview_image);
    document.querySelector('#dialog-content').innerHTML = `
      <section class="creator-profile">
        <div class="creator-cover${image ? ' has-photo' : ''}">${image ? `<img src="${safe(image)}" alt="" />` : '<span>✦</span>'}</div>
        <div class="creator-profile-body">
          <span class="eyebrow">WINFREY CREATOR</span>
          <h2>${safe(creator.name)} ${creator.verified ? '<span class="verified">✓</span>' : ''}</h2>
          <p>${safe(creator.bio || 'Explore this creator’s latest drops.')}</p>
          <button class="share-link" data-share-creator="${safe(creator.id)}">Copy creator link</button>
          <div class="profile-drops">${drops.length ? drops.map((drop) => dropCard(drop)).join('') : '<p class="muted">New drops are on the way.</p>'}</div>
        </div>
      </section>`;
    if (!dialog.open) dialog.showModal();
    activatePreviewPlayback(dialog);
  }

  function activatePreviewPlayback(root) {
    previewObserver?.disconnect();
    const videos = [...root.querySelectorAll('video.drop-preview')];
    if (!videos.length) return;
    if (!('IntersectionObserver' in window)) {
      videos.forEach((video) => video.play().catch(() => {}));
      return;
    }
    previewObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting && entry.intersectionRatio >= 0.55) {
          entry.target.play().catch(() => {});
        } else {
          entry.target.pause();
        }
      }
    }, { threshold: [0, 0.55], root: root === dialog ? dialog : null });
    videos.forEach((video) => {
      previewObserver.observe(video);
      video.addEventListener('timeupdate', () => {
        if (video.dataset.trendWatchTracked || !Number.isFinite(video.duration) || video.duration <= 0) return;
        if (video.currentTime >= video.duration * 0.5) {
          video.dataset.trendWatchTracked = 'true';
          const shareId = video.closest('[data-track-share]')?.dataset.trackShare;
          if (shareId) trackDropEvent(shareId, 'watch');
        }
      });
    });
  }

  function toast(message, variant = '') {
    toastNode.textContent = message;
    toastNode.classList.toggle('tip-success', variant === 'tip-success');
    toastNode.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastNode.classList.remove('show'), 2100);
  }

  async function fetchDirectoryFeed() {
    const apiUrl = `https://api.github.com/repos/ChristopherMorganCaring/winfrey-watch-gate-test/contents/meet-models/data/creators.json?ref=main&_=${Date.now()}`;
    try {
      const response = await fetch(apiUrl, { cache: 'no-store', headers: { Accept: 'application/vnd.github+json' } });
      if (!response.ok) throw new Error('Directory unavailable');
      const file = await response.json();
      const binary = atob(String(file.content || '').replace(/\s/g, ''));
      const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch (apiError) {
      const response = await fetch(`./data/creators.json?v=${Date.now()}`, { cache: 'no-store' });
      if (!response.ok) throw apiError;
      return response.json();
    }
  }

  function toggleSaved(code) {
    if (state.saved.has(code)) state.saved.delete(code);
    else state.saved.add(code);
    try { localStorage.setItem('winfrey:saved-drops', JSON.stringify([...state.saved])); } catch {}
    render();
    toast(state.saved.has(code) ? 'Saved for later.' : 'Removed from saved.');
  }

  document.querySelector('#search').addEventListener('input', (event) => {
    state.query = event.target.value;
    render();
  });
  document.querySelector('#filters').addEventListener('click', (event) => {
    const button = event.target.closest('[data-filter]');
    if (!button) return;
    state.filter = button.dataset.filter;
    document.querySelectorAll('.chip').forEach((chip) => chip.classList.toggle('active', chip === button));
    render();
  });
  document.body.addEventListener('click', (event) => {
    if (event.target.closest('[data-open-transactions]')) {
      const transactionDialog = document.querySelector('#transaction-dialog');
      if (!transactionDialog.open) transactionDialog.showModal();
      loadTransactionHistory();
      return;
    }
    if (event.target.closest('[data-close-transactions]')) {
      document.querySelector('#transaction-dialog').close();
      return;
    }
    const trackedAction = event.target.closest('[data-track-event]');
    const trackedDrop = trackedAction || event.target.closest('[data-track-share]');
    const isUnsave = trackedAction?.dataset.trackEvent === 'save'
      && state.saved.has(trackedAction.dataset.saveCode);
    if (trackedDrop && !isUnsave) {
      trackDropEvent(trackedDrop.dataset.trackShare, trackedAction?.dataset.trackEvent || 'click');
    }

    if (event.target.closest('#open-profile')) {
      state.tab = 'profile';
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      loadAccountProfile();
      return;
    }
    if (event.target.closest('#copy-referral-link')) {
      const link = event.target.closest('#copy-referral-link').dataset.link;
      if (link) {
        const copyResult = navigator.clipboard?.writeText(link);
        if (copyResult) copyResult.then(() => toast('Referral link copied.'))
          .catch(() => window.prompt('Copy your WINFREY referral link:', link));
        else window.prompt('Copy your WINFREY referral link:', link);
      }
      return;
    }
    if (event.target.closest('#creator-welcome-setup')) {
      const link = event.target.closest('#creator-welcome-setup').dataset.link;
      if (!link) return;
      const telegramWebApp = window.Telegram?.WebApp;
      if (telegramWebApp?.openTelegramLink) telegramWebApp.openTelegramLink(link);
      else window.location.href = link;
      return;
    }
    const share = event.target.closest('[data-share-creator]');
    if (share) {
      copyLink(share.dataset.shareCreator, share.dataset.shareItem);
      return;
    }
    const save = event.target.closest('[data-save-code]');
    if (save) {
      toggleSaved(save.dataset.saveCode);
      return;
    }
    const openBundle = event.target.closest('[data-open-bundle]');
    if (openBundle && !event.target.closest('.save-button')) {
      if (Date.now() < suppressBundleOpenUntil) return;
      const drop = state.drops.find((item) => item.content_code === openBundle.dataset.openBundle);
      if (drop) openBundlePreview(drop);
      return;
    }
    const buy = event.target.closest('[data-buy-code]');
    if (buy) {
      openPurchase(buy.dataset.buyCode);
      return;
    }
    const tip = event.target.closest('[data-tip-share]');
    if (tip) {
      openTip(tip.dataset.tipShare, tip.dataset.tipTitle, tip.dataset.tipCreator);
      return;
    }
    const presetTip = event.target.closest('[data-tip-amount]');
    if (presetTip) {
      requestTipConfirmation(presetTip.dataset.tipAmount);
      return;
    }
    if (event.target.closest('#tip-send-custom')) {
      requestTipConfirmation(document.querySelector('#tip-custom-amount').value);
      return;
    }
    if (event.target.closest('#tip-confirm-send')) {
      if (state.tipConfirmation) sendTip(state.tipConfirmation.diamonds);
      return;
    }
    if (event.target.closest('[data-tip-cancel]')) {
      state.tipConfirmation = null;
      document.querySelector('#tip-confirmation').classList.add('hidden');
      document.querySelector('#tip-status').textContent = '';
      return;
    }
    if (event.target.closest('[data-close-tip]')) {
      state.tipConfirmation = null;
      document.querySelector('#tip-dialog').close();
      return;
    }
    const profile = event.target.closest('[data-profile-id]');
    if (profile) {
      const creator = state.creators.find((person) => String(person.id) === profile.dataset.profileId);
      if (creator) showProfile(creator);
      return;
    }
    const tab = event.target.closest('[data-tab]');
    if (tab) {
      state.tab = tab.dataset.tab;
      if (state.tab === 'trending') loadTrending();
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (event.target.closest('[data-open-bot]')) {
      openBotAccount();
      return;
    }
  });
  document.body.addEventListener('scroll', (event) => {
    const carousel = event.target.closest?.('.bundle-preview-carousel');
    if (!carousel) return;
    const count = carousel.querySelectorAll('.bundle-preview-slide').length;
    const position = Math.min(count, Math.round(carousel.scrollLeft / Math.max(1, carousel.clientWidth)) + 1);
    const label = carousel.parentElement.querySelector('[data-bundle-position]');
    if (label) label.textContent = `${position}/${count}`;
  }, true);

  document.querySelector('#dialog-close').addEventListener('click', () => dialog.close());
  document.querySelector('#transaction-dialog').addEventListener('click', (event) => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  });
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  document.querySelector('[data-close-bundle]').addEventListener('click', () => {
    document.querySelector('#bundle-dialog').close();
  });
  document.querySelector('[data-bundle-prev]').addEventListener('click', () => moveBundleSlide(-1));
  document.querySelector('[data-bundle-next]').addEventListener('click', () => moveBundleSlide(1));
  document.querySelector('#bundle-dialog').addEventListener('click', (event) => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  });
  dialog.addEventListener('close', () => {
    previewObserver?.disconnect();
    previewObserver = null;
    dialog.querySelectorAll('video.drop-preview').forEach((video) => video.pause());
  });

  const params = new URLSearchParams(location.search);
  const startCreator = params.get('creator');
  const startItem = params.get('item');
  let initialProfileOpened = false;

  async function loadDirectory() {
    try {
      const data = await fetchDirectoryFeed();
      state.creators = Array.isArray(data)
        ? data.filter((creator) => creator && creator.id && creator.name) : [];
      state.drops = allDrops();
      await Promise.all(state.drops.map(async (drop) => {
        if (!drop.share_id) drop.share_id = await publicDropId(drop.creator.id, drop.content_code);
      }));
      await loadTipTotals();
      render();
      if (startCreator && !initialProfileOpened) {
        const creator = state.creators.find((person) =>
          String(person.id) === startCreator || String(person.username || '').toLowerCase() === startCreator.toLowerCase() ||
          String(person.name || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') === startCreator.toLowerCase());
        if (creator) {
          showProfile(creator);
          if (startItem) {
            const targetDrop = state.drops.find((drop) =>
              String(drop.creator.id) === String(creator.id) && String(drop.share_id) === startItem);
            if (targetDrop) trackDropEvent(targetDrop.share_id, 'click');
            const card = [...dialog.querySelectorAll('[data-content-code]')]
              .find((element) => element.dataset.contentCode === targetDrop?.content_code);
            card?.scrollIntoView({ block: 'center' });
          }
        }
        initialProfileOpened = true;
      }
    } catch {
      if (!state.creators.length) {
        document.querySelector('#empty-title').textContent = 'Drops unavailable right now';
        document.querySelector('#empty-copy').textContent = 'Please try again shortly.';
        empty.classList.remove('hidden');
      }
    }
  }

  loadDirectory();
  loadBillboard();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      loadDirectory();
      loadBillboard();
      if (state.tab === 'profile') loadAccountProfile();
      try {
        const savedScroll = sessionStorage.getItem('winfrey:scroll');
        if (savedScroll !== null) {
          window.scrollTo(0, Number(savedScroll) || 0);
          sessionStorage.removeItem('winfrey:scroll');
        }
      } catch {}
    }
  });
})();
