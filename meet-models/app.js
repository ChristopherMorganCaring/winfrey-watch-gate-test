(() => {
  const tg = window.Telegram?.WebApp;
  tg?.ready();
  tg?.expand();

  const state = { creators: [], filter: 'all', query: '', tab: 'home' };
  const grid = document.querySelector('#creator-grid');
  const featured = document.querySelector('#featured-list');
  const empty = document.querySelector('#empty-state');
  const dialog = document.querySelector('#creator-dialog');
  let previewObserver = null;
  const safe = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const assetUrl = (value) => {
    if (!value) return '';
    try {
      const url = new URL(value, location.href);
      return url.protocol === 'https:' || (url.origin === location.origin && !String(value).startsWith('//')) ? url.href : '';
    } catch { return ''; }
  };
  const initials = (name) => String(name || 'M').trim().split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase();
  const priceInDiamonds = (item) => {
    const dollars = Number(item.price_usd || 0);
    if (dollars <= 0) return 'FREE';
    const amount = Number.isFinite(Number(item.price_diamonds))
      ? Number(item.price_diamonds)
      : Math.ceil(dollars * 20);
    return `💎 ${amount.toLocaleString()}`;
  };

  function visibleCreators() {
    const q = state.query.trim().toLowerCase();
    const matching = state.creators.filter((creator) => {
      const tags = (creator.tags || []).map((tag) => String(tag).toLowerCase());
      const matchesFilter = state.filter === 'all' ||
        (state.filter === 'hot' && creator.hot) ||
        (state.filter === 'verified' && creator.verified) ||
        tags.some((tag) => tag.includes(state.filter));
      const matchesQuery = !q || `${creator.name || ''} ${creator.bio || ''} ${tags.join(' ')}`.toLowerCase().includes(q);
      return matchesFilter && matchesQuery;
    });
    return state.tab === 'trending'
      ? matching.sort((a, b) => Number(Boolean(b.hot)) - Number(Boolean(a.hot)) || Number(b.followers || 0) - Number(a.followers || 0))
      : matching;
  }

  function showProfile(creator) {
    const items = (creator.items || []).map((item) => {
      const previewUrl = assetUrl(item.preview_url);
      const media = previewUrl
        ? (item.preview_media_type === 'video'
          ? `<video class="item-preview" src="${safe(previewUrl)}" muted playsinline loop autoplay preload="metadata"></video>`
          : `<img class="item-preview" src="${safe(previewUrl)}" alt="Preview for ${safe(item.title || 'creator content')}" loading="lazy" />`)
        : '';
      const details = `<span class="item-details"><b>${safe(item.title || 'Private content')}</b><small>${safe(item.description || '')}</small></span>`;
      return item.content_code
        ? `<article class="content-tile">${media}${details}<button class="content-buy" data-item-code="${safe(item.content_code)}">${safe(priceInDiamonds(item))}</button></article>`
        : `<div class="content-tile">${media}${details}</div>`;
    }).join('');
    const preview = assetUrl(creator.preview_image);
    document.querySelector('#dialog-content').innerHTML = `
      <div class="dialog-cover${preview ? ' has-photo' : ''}">${preview ? `<img class="cover-photo" src="${safe(preview)}" alt="" />` : ''}<span class="cover-initial">${safe(initials(creator.name))}</span></div>
      <div class="dialog-content">
        <span class="eyebrow">${creator.verified ? '✓ VERIFIED CREATOR' : 'MEET THE CREATOR'}</span>
        <h2>${safe(creator.name)}</h2>
        <div class="card-tags">${(creator.tags || []).map((tag) => `<span class="tag">${safe(tag)}</span>`).join('')}</div>
        <p>${safe(creator.bio || 'More about this creator is coming soon.')}</p>
        ${items ? `<div class="dialog-items">${items}</div>` : '<p class="muted">New content is being prepared.</p>'}
        <p class="purchase-note">After payment is confirmed, your content is delivered in this Telegram chat.</p>
        <button class="profile-support" data-bot-action="support">Need help? Open support in Telegram →</button>
      </div>`;
    if (!dialog.open) dialog.showModal();
    activatePreviewPlayback();
  }

  function playPreview(video) {
    document.querySelectorAll('video.item-preview').forEach((other) => {
      if (other !== video) other.pause();
    });
    video.play().catch(() => {});
  }

  function activatePreviewPlayback() {
    previewObserver?.disconnect();
    const videos = [...dialog.querySelectorAll('video.item-preview')];
    if (!videos.length) return;
    if (!('IntersectionObserver' in window)) {
      videos.forEach(playPreview);
      return;
    }
    previewObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
          playPreview(entry.target);
        } else {
          entry.target.pause();
        }
      });
    }, { root: dialog, threshold: [0, 0.6] });
    videos.forEach((video) => previewObserver.observe(video));
  }

  function card(creator) {
    const tags = (creator.tags || []).slice(0, 3).map((tag) => `<span class="tag">${safe(tag)}</span>`).join('');
    const badge = creator.hot ? '🔥 TRENDING' : creator.featured ? '✦ FEATURED' : 'MEET THE CREATOR';
    const preview = assetUrl(creator.preview_image);
    return `<article class="creator-card">
      <button class="cover-button" data-profile="${safe(creator.id)}" aria-label="View ${safe(creator.name)} profile">
        <div class="card-cover${preview ? ' has-photo' : ''}">${preview ? `<img class="cover-photo" src="${safe(preview)}" alt="" loading="lazy" />` : ''}<span class="cover-badge">${badge}</span><span class="cover-initial">${safe(initials(creator.name))}</span><span class="cover-play">↗</span></div>
      </button>
      <div class="card-body"><h3 class="creator-title">${safe(creator.name)} ${creator.verified ? '<span class="verified" title="Verified">✓</span>' : ''}</h3>
      <div class="card-tags">${tags}</div>
      <div class="card-meta"><button class="text-button" data-profile="${safe(creator.id)}">View profile　→</button></div></div>
    </article>`;
  }

  function render() {
    const people = visibleCreators();
    const showHome = state.tab === 'home' || state.tab === 'trending';
    document.querySelector('#main-content').classList.toggle('hidden', !showHome);
    document.querySelector('#earn-screen').classList.toggle('hidden', state.tab !== 'earn');
    document.querySelector('#profile-screen').classList.toggle('hidden', state.tab !== 'profile');
    document.querySelectorAll('.nav-item').forEach((button) => button.classList.toggle('active', button.dataset.tab === state.tab));
    document.querySelector('#directory-title').textContent = state.tab === 'trending' ? 'Trending now' : 'Creator directory';
    document.querySelector('#result-count').textContent = people.length ? `${people.length} creator${people.length === 1 ? '' : 's'}` : '';
    grid.innerHTML = people.map(card).join('');
    const highlights = state.creators.filter((person) => person.featured);
    featured.innerHTML = highlights.map((person) => `<button class="featured-person" data-profile="${safe(person.id)}"><span class="featured-avatar"><span>${safe(initials(person.name))}</span></span><span>${safe(person.name)}</span></button>`).join('');
    document.querySelector('#featured-section').classList.toggle('hidden', !highlights.length || state.tab === 'trending');
    const noMatch = !people.length;
    empty.classList.toggle('hidden', !noMatch);
    grid.classList.toggle('hidden', noMatch);
    document.querySelector('#empty-title').textContent = state.creators.length && state.query ? 'No matches yet' : 'Your next favorite is on the way';
    document.querySelector('#empty-copy').textContent = state.creators.length && state.query ? 'Try another name or category.' : 'New creator profiles will appear here as they’re published.';
  }

  function sendBotAction(payload) {
    if (tg?.sendData) {
      tg.sendData(JSON.stringify(payload));
      return;
    }
    toast('Open this page inside Telegram to continue.');
  }

  function toast(message) {
    let node = document.querySelector('.toast');
    if (!node) { node = document.createElement('div'); node.className = 'toast'; document.body.append(node); }
    node.textContent = message;
    node.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => node.classList.remove('show'), 2200);
  }

  document.querySelector('#search').addEventListener('input', (event) => { state.query = event.target.value; render(); });
  document.querySelector('#filters').addEventListener('click', (event) => {
    const button = event.target.closest('[data-filter]');
    if (!button) return;
    state.filter = button.dataset.filter;
    document.querySelectorAll('.chip').forEach((chip) => chip.classList.toggle('active', chip === button));
    render();
  });
  document.body.addEventListener('click', (event) => {
    const previewVideo = event.target.closest('video.item-preview');
    if (previewVideo) {
      if (previewVideo.paused) {
        previewVideo.muted = false;
        playPreview(previewVideo);
      } else if (previewVideo.muted) {
        previewVideo.muted = false;
      } else {
        previewVideo.pause();
      }
      return;
    }
    const profileButton = event.target.closest('[data-profile]');
    if (profileButton) {
      const creator = state.creators.find((person) => String(person.id) === profileButton.dataset.profile);
      if (creator) showProfile(creator);
      return;
    }
    const itemButton = event.target.closest('[data-item-code]');
    if (itemButton) { sendBotAction({ doc: 'meet_models', action: 'open_item', content_code: itemButton.dataset.itemCode }); return; }
    const tab = event.target.closest('[data-tab]');
    if (tab) { state.tab = tab.dataset.tab; render(); return; }
    const action = event.target.closest('[data-bot-action]');
    if (action) { sendBotAction({ doc: 'meet_models', action: action.dataset.botAction }); return; }
    if (event.target.closest('[data-close-app]')) { tg?.close(); return; }
  });
  document.querySelector('#profile-shortcut').addEventListener('click', () => { state.tab = 'profile'; render(); });
  document.querySelector('#dialog-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => {
    previewObserver?.disconnect();
    previewObserver = null;
    dialog.querySelectorAll('video.item-preview').forEach((video) => video.pause());
  });
  const firstName = tg?.initDataUnsafe?.user?.first_name;
  if (firstName) document.querySelector('#profile-name').textContent = `, ${firstName}`;
  const params = new URLSearchParams(location.search);
  const startCreator = params.get('creator');
  let firstDirectoryLoad = true;

  async function fetchDirectoryFeed() {
    const apiUrl = `https://api.github.com/repos/ChristopherMorganCaring/winfrey-watch-gate-test/contents/meet-models/data/creators.json?ref=main&_=${Date.now()}`;
    try {
      const response = await fetch(apiUrl, {
        cache: 'no-store',
        headers: { Accept: 'application/vnd.github+json' },
      });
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

  async function loadCreatorDirectory(manual = false) {
    const refreshButton = document.querySelector('#refresh-directory');
    refreshButton?.classList.add('loading');
    try {
      const data = await fetchDirectoryFeed();
      const feed = Array.isArray(data) ? data.filter((creator) => creator && creator.id && creator.name) : [];
      const creator = startCreator ? feed.find((person) => String(person.id) === startCreator) : null;
      state.creators = creator ? [creator] : [];
      const shouldOpenProfile = firstDirectoryLoad && Boolean(creator);
      firstDirectoryLoad = false;
      render();
      if (!startCreator) {
        document.querySelector('#empty-title').textContent = 'Creator page unavailable';
        document.querySelector('#empty-copy').textContent = 'Ask the creator for their WINFREY link.';
      } else if (!creator) {
        document.querySelector('#empty-title').textContent = 'Creator not found';
        document.querySelector('#empty-copy').textContent = 'Check the link and try again.';
      } else if (shouldOpenProfile || dialog.open) {
        showProfile(creator);
      }
      if (manual) toast('Profile is up to date.');
    } catch {
      if (!state.creators.length) {
        document.querySelector('#empty-title').textContent = 'Profiles unavailable';
        document.querySelector('#empty-copy').textContent = 'Please try again shortly.';
        render();
      }
      if (manual) toast('Could not refresh right now. Try again shortly.');
    } finally {
      refreshButton?.classList.remove('loading');
    }
  }

  document.querySelector('#refresh-directory')?.addEventListener('click', () => loadCreatorDirectory(true));
  loadCreatorDirectory();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) loadCreatorDirectory();
  });
})();
