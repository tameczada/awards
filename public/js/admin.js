(() => {
  const API = '/api';
  let token = localStorage.getItem('admin_token') || null;
  let categoriesCache = [];
  let openCatId = null;
  let autoAdvancePollStarted = false;

  const $ = (id) => document.getElementById(id);

  const els = {
    authScreen: $('auth-screen'),
    dashboard: $('dashboard'),
    loginForm: $('login-form'),
    loginMsg: $('login-msg'),
    setupCard: $('setup-card'),
    setupForm: $('setup-form'),
    setupMsg: $('setup-msg'),
    showSetup: $('show-setup'),
    showLogin: $('show-login'),
    adminUsername: $('admin-username'),
    logoutBtn: $('logout-btn'),
    toast: $('admin-toast'),
    catList: $('categories-admin-list'),
    queueList: $('queue-list'),
    newCatBtn: $('new-category-btn'),
    modal: $('category-modal'),
    modalTitle: $('category-modal-title'),
    modalClose: $('category-modal-close'),
    catForm: $('category-form'),
    catFormMsg: $('category-form-msg'),
    settingsForm: $('settings-form'),
    bgUpload: $('bg-upload'),
    bgPreview: $('bg-preview'),
    bgStatus: $('bg-status'),
  };

  function showToast(msg, isErr = false) {
    els.toast.textContent = msg;
    els.toast.classList.toggle('err', isErr);
    els.toast.classList.add('show');
    setTimeout(() => els.toast.classList.remove('show'), 3200);
  }

  async function api(path, opts = {}) {
    const headers = opts.headers || {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (!(opts.body instanceof FormData) && opts.body) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${API}${path}`, { ...opts, headers });
    let data = null;
    try { data = await res.json(); } catch { /* sem corpo */ }
    if (res.status === 401) {
      logout();
      throw new Error('Sessão expirada, faça login novamente');
    }
    if (!res.ok) throw new Error((data && data.error) || 'Erro na requisição');
    return data;
  }

  function escapeHtml(str) {
    const p = document.createElement('p');
    p.textContent = str || '';
    return p.innerHTML;
  }

  // ===== AUTH =====
  function logout() {
    token = null;
    localStorage.removeItem('admin_token');
    els.dashboard.style.display = 'none';
    els.authScreen.style.display = 'flex';
  }

  async function checkSession() {
    if (!token) return;
    try {
      const me = await api('/admin/me');
      els.adminUsername.textContent = me.username;
      els.authScreen.style.display = 'none';
      els.dashboard.style.display = 'grid';
      await loadCategoriesAdmin();
      loadSettingsAdmin();
      loadDashboardLink();
      loadTwitchConfig();
      loadMusic();
      // atualiza sozinho enquanto a fila automática estiver avançando —
      // assim o admin vê a categoria trocando sem precisar dar refresh
      if (!autoAdvancePollStarted) {
        autoAdvancePollStarted = true;
        setInterval(() => loadCategoriesAdmin({ silent: true, poll: true }), 8000);
      }
    } catch {
      logout();
    }
  }

  els.showSetup.addEventListener('click', () => {
    els.loginForm.closest('.auth-card').style.display = 'none';
    els.setupCard.style.display = 'block';
  });
  els.showLogin.addEventListener('click', () => {
    els.setupCard.style.display = 'none';
    els.loginForm.closest('.auth-card').style.display = 'block';
  });

  els.loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.loginMsg.textContent = '';
    els.loginMsg.classList.remove('ok');
    const btn = $('login-btn');
    btn.disabled = true;
    try {
      const data = await api('/admin/login', {
        method: 'POST',
        body: JSON.stringify({ username: $('login-username').value.trim(), password: $('login-password').value }),
      });
      token = data.token;
      localStorage.setItem('admin_token', token);
      els.loginMsg.textContent = 'Entrando…';
      els.loginMsg.classList.add('ok');
      await checkSession();
    } catch (err) {
      els.loginMsg.textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });

  els.setupForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.setupMsg.textContent = '';
    els.setupMsg.classList.remove('ok');
    const btn = $('setup-btn');
    btn.disabled = true;
    try {
      await api('/admin/setup', {
        method: 'POST',
        body: JSON.stringify({
          setup_key: $('setup-key').value,
          username: $('setup-username').value.trim(),
          password: $('setup-password').value,
        }),
      });
      els.setupMsg.textContent = 'Admin criado! Faça login.';
      els.setupMsg.classList.add('ok');
      setTimeout(() => els.showLogin.click(), 1200);
    } catch (err) {
      els.setupMsg.textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });

  els.logoutBtn.addEventListener('click', logout);

  // ===== TABS =====
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.admin-tab').forEach((t) => t.classList.remove('active'));
      btn.classList.add('active');
      $(`tab-${btn.dataset.tab}`).classList.add('active');
    });
  });

  // ===== CONFIGURAÇÕES =====
  let currentSettings = {};

  async function loadSettingsAdmin() {
    try {
      const s = await api('/settings');
      currentSettings = s;
      $('settings-title').value = s.site_title || '';
      $('settings-subtitle').value = s.site_subtitle || '';

      // fundo: imagem ou cor
      const mode = s.background_mode === 'color' ? 'color' : 'image';
      setBgMode(mode, { silent: true });
      if (s.background_image_url) {
        els.bgPreview.style.backgroundImage = `url('${s.background_image_url}')`;
        els.bgPreview.textContent = '';
      } else {
        els.bgPreview.textContent = 'Nenhuma imagem definida ainda';
      }
      const bgColor = s.background_color || '#16110d';
      $('bg-color-input').value = bgColor;
      $('bg-color-hex').value = bgColor.toUpperCase();

      // tema de cores
      if (window.applyVotacaoTheme) window.applyVotacaoTheme(s.theme, s.custom_colors);
      renderThemeSwatches(s.theme || 'premiere');
      renderCustomColorFields(s.custom_colors || {});
      $('custom-colors-panel').style.display = s.theme === 'custom' ? 'block' : 'none';

      // tipografia
      if (window.applyVotacaoFont) window.applyVotacaoFont(s.font_pair);
      renderFontSwatches(s.font_pair || 'classic');

      $('dashboard-open-delay').value = s.dashboard_open_delay_seconds ?? 10;

      // imagem de fundo própria do dashboard
      renderDashboardBg(s.dashboard_custom_bg_url);

      // fundo do dashboard = imagem da categoria em foco (desfocada)
      $('dashboard-bg-toggle').checked = !!s.dashboard_bg_from_card;

      // popup "quem votou em quê" no dashboard
      $('dashboard-voters-toggle').checked = !!s.dashboard_show_voters;

      // toast em tempo real a cada voto
      $('dashboard-vote-toasts-toggle').checked = !!s.dashboard_show_vote_toasts;

      // cortina de abertura e música da cortina
      $('dashboard-curtain-toggle').checked = s.dashboard_curtain_enabled !== false;
      $('dashboard-curtain-sound-toggle').checked = s.dashboard_curtain_sound_enabled !== false;
    } catch (err) {
      showToast(err.message, true);
    }
  }

  $('dashboard-bg-toggle').addEventListener('change', async (e) => {
    try {
      await api('/admin/settings', { method: 'PUT', body: JSON.stringify({ dashboard_bg_from_card: e.target.checked }) });
      showToast(e.target.checked ? 'Fundo do dashboard agora usa a imagem da categoria!' : 'Fundo do dashboard voltou ao padrão.');
    } catch (err) {
      e.target.checked = !e.target.checked;
      showToast(err.message, true);
    }
  });

  $('dashboard-voters-toggle').addEventListener('change', async (e) => {
    try {
      await api('/admin/settings', { method: 'PUT', body: JSON.stringify({ dashboard_show_voters: e.target.checked }) });
      showToast(e.target.checked ? 'Popup "quem votou" ativado no dashboard!' : 'Popup "quem votou" desativado.');
    } catch (err) {
      e.target.checked = !e.target.checked;
      showToast(err.message, true);
    }
  });

  $('dashboard-vote-toasts-toggle').addEventListener('change', async (e) => {
    try {
      await api('/admin/settings', { method: 'PUT', body: JSON.stringify({ dashboard_show_vote_toasts: e.target.checked }) });
      showToast(e.target.checked ? 'Toast em tempo real ativado!' : 'Toast em tempo real desativado.');
    } catch (err) {
      e.target.checked = !e.target.checked;
      showToast(err.message, true);
    }
  });

  $('dashboard-curtain-toggle').addEventListener('change', async (e) => {
    try {
      await api('/admin/settings', { method: 'PUT', body: JSON.stringify({ dashboard_curtain_enabled: e.target.checked }) });
      showToast(e.target.checked ? 'Cortina de abertura ativada!' : 'Cortina de abertura desativada — dashboard abre direto.');
    } catch (err) {
      e.target.checked = !e.target.checked;
      showToast(err.message, true);
    }
  });

  $('dashboard-curtain-sound-toggle').addEventListener('change', async (e) => {
    try {
      await api('/admin/settings', { method: 'PUT', body: JSON.stringify({ dashboard_curtain_sound_enabled: e.target.checked }) });
      showToast(e.target.checked ? 'Música da cortina ativada!' : 'Música da cortina desativada.');
    } catch (err) {
      e.target.checked = !e.target.checked;
      showToast(err.message, true);
    }
  });

  // ===== FUNDO: IMAGEM OU COR =====
  function setBgMode(mode, { silent = false } = {}) {
    document.querySelectorAll('#bg-mode-toggle .mode-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
    $('bg-image-panel').style.display = mode === 'image' ? 'block' : 'none';
    $('bg-color-panel').style.display = mode === 'color' ? 'block' : 'none';
    if (!silent) saveBgMode(mode);
  }

  async function saveBgMode(mode) {
    try {
      await api('/admin/settings', { method: 'PUT', body: JSON.stringify({ background_mode: mode }) });
      showToast(mode === 'image' ? 'Usando imagem de fundo' : 'Usando cor sólida de fundo');
    } catch (err) {
      showToast(err.message, true);
    }
  }

  document.querySelectorAll('#bg-mode-toggle .mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => setBgMode(btn.dataset.mode));
  });

  $('bg-color-input').addEventListener('input', (e) => {
    $('bg-color-hex').value = e.target.value.toUpperCase();
  });
  $('bg-color-hex').addEventListener('input', (e) => {
    let v = e.target.value.trim();
    if (v && !v.startsWith('#')) v = `#${v}`;
    if (/^#[0-9a-fA-F]{6}$/.test(v)) $('bg-color-input').value = v;
  });
  $('bg-color-save').addEventListener('click', async () => {
    const hex = $('bg-color-input').value;
    try {
      await api('/admin/settings', { method: 'PUT', body: JSON.stringify({ background_color: hex, background_mode: 'color' }) });
      showToast('Cor de fundo aplicada!');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // ===== TEMA DE CORES =====
  function renderThemeSwatches(activeKey) {
    const container = $('theme-swatches');
    if (!container || !window.VOTACAO_THEMES) return;
    container.innerHTML = '';
    Object.entries(window.VOTACAO_THEMES).forEach(([key, t]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `theme-swatch ${key === activeKey ? 'active' : ''}`;
      btn.dataset.theme = key;
      btn.innerHTML = `
        <span class="theme-swatch-dots">
          <span style="background:${t.swatch[0]}"></span>
          <span style="background:${t.swatch[1]}"></span>
        </span>
        <span class="theme-swatch-label">${t.label}</span>
      `;
      btn.addEventListener('click', () => selectTheme(key));
      container.appendChild(btn);
    });

    const customBtn = document.createElement('button');
    customBtn.type = 'button';
    customBtn.className = `theme-swatch ${activeKey === 'custom' ? 'active' : ''}`;
    customBtn.dataset.theme = 'custom';
    customBtn.innerHTML = `
      <span class="theme-swatch-dots">
        <span style="background:conic-gradient(from 0deg, #cba135, #ff4f9a, #34c78a, #3fa9e8, #a875e8, #cba135)"></span>
      </span>
      <span class="theme-swatch-label">Personalizado</span>
    `;
    customBtn.addEventListener('click', () => selectTheme('custom'));
    container.appendChild(customBtn);
  }

  async function selectTheme(key) {
    renderThemeSwatches(key);
    $('custom-colors-panel').style.display = key === 'custom' ? 'block' : 'none';

    if (key === 'custom') {
      // aplica as cores personalizadas já salvas (ou os defaults atuais) sem precisar salvar de novo
      if (window.applyVotacaoTheme) window.applyVotacaoTheme('custom', currentSettings.custom_colors || {});
    } else if (window.applyVotacaoTheme) {
      window.applyVotacaoTheme(key);
    }

    try {
      await api('/admin/settings', { method: 'PUT', body: JSON.stringify({ theme: key }) });
      currentSettings.theme = key;
      showToast(key === 'custom' ? 'Modo personalizado ativado' : 'Tema aplicado!');
    } catch (err) {
      showToast(err.message, true);
    }
  }

  // ===== CORES PERSONALIZADAS =====
  const COLOR_FIELD_LABELS = {
    gold: 'Destaque principal',
    goldSoft: 'Destaque claro',
    crimson: 'Cor secundária',
    crimsonSoft: 'Secundária clara',
    void: 'Fundo da página',
    card: 'Fundo dos cartões',
    cream: 'Cor do texto',
  };
  const COLOR_FIELD_DEFAULTS = {
    gold: '#cba135', goldSoft: '#e4c874', crimson: '#7a1f2b', crimsonSoft: '#9c3040',
    void: '#16110d', card: '#211a14', cream: '#f3e9d7',
  };

  function renderCustomColorFields(customColors) {
    const grid = $('custom-colors-grid');
    if (!grid || !window.VOTACAO_COLOR_KEYS) return;
    grid.innerHTML = '';
    window.VOTACAO_COLOR_KEYS.forEach((key) => {
      const value = customColors[key] || COLOR_FIELD_DEFAULTS[key];
      const field = document.createElement('label');
      field.className = 'custom-color-field';
      field.innerHTML = `
        <input type="color" data-color-key="${key}" value="${value}" />
        <span>${COLOR_FIELD_LABELS[key]}</span>
      `;
      grid.appendChild(field);
    });

    grid.querySelectorAll('input[type="color"]').forEach((input) => {
      input.addEventListener('input', () => {
        const colors = collectCustomColors();
        if (window.applyVotacaoTheme) window.applyVotacaoTheme('custom', colors);
      });
    });
  }

  function collectCustomColors() {
    const colors = {};
    document.querySelectorAll('#custom-colors-grid input[type="color"]').forEach((input) => {
      colors[input.dataset.colorKey] = input.value;
    });
    return colors;
  }

  $('custom-colors-save').addEventListener('click', async () => {
    const colors = collectCustomColors();
    try {
      await api('/admin/settings', { method: 'PUT', body: JSON.stringify({ theme: 'custom', custom_colors: colors }) });
      currentSettings.theme = 'custom';
      currentSettings.custom_colors = colors;
      renderThemeSwatches('custom');
      showToast('Cores personalizadas salvas!');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // ===== TIPOGRAFIA =====
  function renderFontSwatches(activeKey) {
    const container = $('font-swatches');
    if (!container || !window.VOTACAO_FONTS) return;
    container.innerHTML = '';
    Object.entries(window.VOTACAO_FONTS).forEach(([key, f]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `font-swatch ${key === activeKey ? 'active' : ''}`;
      btn.innerHTML = `
        <div class="font-swatch-preview" style="font-family:${f.display};font-style:${f.italic ? 'italic' : 'normal'}">Aa</div>
        <div class="font-swatch-label">${f.label}</div>
      `;
      btn.addEventListener('click', () => selectFont(key));
      container.appendChild(btn);
    });
  }

  async function selectFont(key) {
    if (window.applyVotacaoFont) window.applyVotacaoFont(key);
    renderFontSwatches(key);
    try {
      await api('/admin/settings', { method: 'PUT', body: JSON.stringify({ font_pair: key }) });
      currentSettings.font_pair = key;
      showToast('Fonte aplicada!');
    } catch (err) {
      showToast(err.message, true);
    }
  }

  els.settingsForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ site_title: $('settings-title').value, site_subtitle: $('settings-subtitle').value }),
      });
      showToast('Textos salvos!');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  els.bgUpload.addEventListener('change', async () => {
    const file = els.bgUpload.files[0];
    if (!file) return;
    els.bgStatus.textContent = 'Enviando imagem…';
    try {
      const fd = new FormData();
      fd.append('image', file);
      const data = await api('/admin/settings/background', { method: 'POST', body: fd });
      els.bgPreview.style.backgroundImage = `url('${data.background_image_url}')`;
      els.bgPreview.textContent = '';
      els.bgStatus.textContent = 'Imagem de fundo atualizada ✓';
      showToast('Imagem de fundo atualizada!');
    } catch (err) {
      console.error('Falha ao enviar imagem de fundo:', err);
      els.bgStatus.textContent = '';
      showToast(err.message, true);
    } finally {
      els.bgUpload.value = '';
    }
  });

  $('dashboard-open-delay').addEventListener('change', async (e) => {
    try {
      await api('/admin/settings', { method: 'PUT', body: JSON.stringify({ dashboard_open_delay_seconds: Number(e.target.value) }) });
      showToast('Tempo para abrir a votação salvo!');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // ===== IMAGEM DE FUNDO DO DASHBOARD =====
  function renderDashboardBg(url) {
    const preview = $('dashboard-custom-bg-preview');
    preview.style.backgroundImage = url ? `url('${url}')` : '';
    preview.textContent = url ? '' : 'Nenhuma imagem definida ainda';
    $('dashboard-custom-bg-remove').style.display = url ? 'inline-block' : 'none';
  }

  $('dashboard-custom-bg-upload').addEventListener('change', async (e) => {
    const input = e.target;
    const file = input.files[0];
    if (!file) return;
    const status = $('dashboard-custom-bg-status');
    status.textContent = 'Enviando imagem…';
    try {
      const fd = new FormData();
      fd.append('image', file);
      const data = await api('/admin/settings/dashboard-background', { method: 'POST', body: fd });
      renderDashboardBg(data.dashboard_custom_bg_url);
      status.textContent = 'Fundo do dashboard atualizado ✓';
      showToast('Imagem do dashboard atualizada!');
    } catch (err) {
      status.textContent = '';
      showToast(err.message, true);
    } finally {
      input.value = '';
    }
  });

  $('dashboard-custom-bg-remove').addEventListener('click', async () => {
    try {
      await api('/admin/settings/dashboard-background', { method: 'DELETE' });
      renderDashboardBg(null);
      $('dashboard-custom-bg-status').textContent = '';
      showToast('Imagem do dashboard removida.');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // ===== MÚSICAS DO DASHBOARD =====
  async function loadMusic() {
    const list = $('music-list');
    try {
      const tracks = await api('/music');
      list.innerHTML = tracks.length
        ? tracks.map((t) => `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:1rem; padding:0.5rem 0; border-bottom:1px solid var(--line)">
            <span>🎵 ${escapeHtml(t.title)}</span>
            <button type="button" class="icon-btn danger" data-music-file="${t.file}">Excluir</button>
          </div>`).join('')
        : '<p class="panel-hint">Nenhuma música enviada ainda.</p>';
    } catch (err) {
      list.innerHTML = `<p class="panel-hint">${escapeHtml(err.message)}</p>`;
    }
  }

  $('music-upload').addEventListener('change', async (e) => {
    const input = e.target;
    const files = Array.from(input.files);
    const status = $('music-status');
    let sent = 0;
    for (const [i, file] of files.entries()) {
      status.textContent = `Enviando ${i + 1} de ${files.length}: ${file.name}…`;
      try {
        const fd = new FormData();
        fd.append('audio', file);
        await api('/admin/music', { method: 'POST', body: fd });
        sent += 1;
      } catch (err) {
        showToast(`${file.name}: ${err.message}`, true);
      }
    }
    status.textContent = files.length ? `${sent} de ${files.length} música(s) enviada(s)` : '';
    input.value = '';
    loadMusic();
  });

  $('music-list').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-music-file]');
    if (!btn || !confirm('Excluir essa música?')) return;
    try {
      await api(`/admin/music/${encodeURIComponent(btn.dataset.musicFile)}`, { method: 'DELETE' });
      loadMusic();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // ===== CATEGORIAS: LISTAGEM =====
  // enquanto tem opções abertas ou o modal aberto, o refresh automático não
  // redesenha a lista, pra não fechar nada nem apagar o que está sendo digitado
  const isEditing = () => !!openCatId || els.modal.classList.contains('open');

  async function loadCategoriesAdmin({ silent = false, poll = false } = {}) {
    if (poll && isEditing()) return loadAutoAdvanceStatus();
    if (!silent) els.catList.innerHTML = `<div class="loading-state"><div class="spinner"></div>Carregando…</div>`;
    try {
      const fresh = await api('/admin/categories');
      if (poll && isEditing()) return; // abriu algo enquanto a resposta chegava
      categoriesCache = fresh;
      renderQueue();
      // guarda o painel aberto pra ele não piscar/fechar durante o redesenho
      const openBody = openCatId ? $(`cat-body-${openCatId}`) : null;
      renderCategoriesAdmin();
      if (openBody) {
        const placeholder = $(`cat-body-${openCatId}`);
        if (placeholder) placeholder.replaceWith(openBody);
      }
      await loadAutoAdvanceStatus();
      // reabre o painel que estava expandido antes do refresh, se ainda existir
      if (openCatId && categoriesCache.some((c) => c.id === openCatId)) {
        const body = $(`cat-body-${openCatId}`);
        if (body) {
          body.classList.add('open');
          await renderCategoryBody(openCatId, body);
        }
      }
    } catch (err) {
      els.catList.innerHTML = `<div class="empty-state"><h3>Erro ao carregar</h3><p>${escapeHtml(err.message)}</p></div>`;
    }
  }

  // ===== FILA DE ESPERA =====
  function renderQueue() {
    const waiting = categoriesCache.filter((c) => c.status === 'agendada');
    if (!waiting.length) {
      els.queueList.innerHTML = `<div class="queue-empty">Nenhuma categoria esperando. Crie uma nova categoria pra ela entrar na fila.</div>`;
      return;
    }
    els.queueList.innerHTML = waiting.map((cat, idx) => {
      const thumb = cat.image_url ? `style="background-image:url('${cat.image_url}')"` : '';
      return `
        <div class="queue-card">
          <span class="queue-position">${idx + 1}º</span>
          <div class="queue-thumb" ${thumb}></div>
          <div class="queue-title">
            <strong>${escapeHtml(cat.name)}</strong>
            <span>${cat.options_count} opç${cat.options_count === 1 ? 'ão' : 'ões'}</span>
          </div>
          <div class="queue-card-actions">
            <button class="btn-start" data-start="${cat.id}">▶ sem tempo</button>
            <button class="btn-start-timed" data-start-timed="${cat.id}">⏱ com tempo</button>
          </div>
        </div>
      `;
    }).join('');
    els.queueList.querySelectorAll('[data-start]').forEach((btn) => {
      btn.addEventListener('click', () => startCategory(btn.dataset.start));
    });
    els.queueList.querySelectorAll('[data-start-timed]').forEach((btn) => {
      btn.addEventListener('click', () => startCategoryTimed(btn.dataset.startTimed));
    });
  }

  async function startCategory(id) {
    const cat = categoriesCache.find((c) => c.id === id);
    try {
      await api(`/admin/categories/${id}/start`, { method: 'POST' });
      showToast(`"${cat ? cat.name : 'Categoria'}" está no ar — dashboard atualizado!`);
      await loadCategoriesAdmin();
      await loadAutoAdvanceStatus();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  function readAutoAdvanceFields() {
    const votingSeconds = (Number($('auto-voting-min').value) || 0) * 60 + (Number($('auto-voting-sec').value) || 0);
    const transitionSeconds = (Number($('auto-transition-min').value) || 0) * 60 + (Number($('auto-transition-sec').value) || 0);
    return { votingSeconds, transitionSeconds };
  }

  async function startCategoryTimed(id) {
    const cat = categoriesCache.find((c) => c.id === id);
    const { votingSeconds, transitionSeconds } = readAutoAdvanceFields();
    if (votingSeconds <= 0) {
      showToast('Digite quanto tempo a votação deve durar', true);
      return;
    }
    try {
      await api(`/admin/categories/${id}/start-auto`, {
        method: 'POST',
        body: JSON.stringify({ voting_seconds: votingSeconds, transition_seconds: transitionSeconds }),
      });
      showToast(`"${cat ? cat.name : 'Categoria'}" no ar — fila automática ligada!`);
      await loadCategoriesAdmin();
      await loadAutoAdvanceStatus();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function stopAutoAdvance() {
    try {
      await api('/admin/auto-advance/stop', { method: 'POST' });
      showToast('Fila automática parada — a categoria atual continua no ar.');
      await loadAutoAdvanceStatus();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function loadAutoAdvanceStatus() {
    try {
      const status = await api('/admin/auto-advance');
      const onView = $('auto-advance-on-view');
      if (status.enabled) {
        const cat = categoriesCache.find((c) => c.id === status.focused_category_id);
        const mm = Math.floor((status.voting_seconds || 0) / 60);
        const ss = (status.voting_seconds || 0) % 60;
        const tm = Math.floor((status.transition_seconds || 0) / 60);
        const ts = (status.transition_seconds || 0) % 60;
        $('auto-advance-status-text').textContent =
          `🔁 Fila automática rodando (votação ${mm}:${String(ss).padStart(2, '0')} · troca ${tm}:${String(ts).padStart(2, '0')})${cat ? ` — agora em "${cat.name}"` : ''}`;
        onView.style.display = 'flex';
      } else {
        onView.style.display = 'none';
      }
    } catch { /* falha silenciosa — não é crítico pra tela carregar */ }
  }
  $('stop-auto-queue-btn').addEventListener('click', stopAutoAdvance);


  function renderCategoriesAdmin() {
    if (!categoriesCache.length) {
      els.catList.innerHTML = `<div class="empty-state"><h3>Nenhuma categoria ainda</h3><p>Clique em "Nova categoria" para começar.</p></div>`;
      return;
    }
    els.catList.innerHTML = '';
    categoriesCache.forEach((cat) => {
      const card = document.createElement('div');
      card.className = 'admin-cat-card';
      const thumb = cat.image_url ? `style="background-image:url('${cat.image_url}')"` : '';
      // pausar/retomar só faz sentido enquanto a categoria está (ou estaria) aberta
      const canPause = cat.status === 'aberta' || cat.status === 'pausada';
      const pauseBtn = canPause
        ? `<button class="icon-btn" data-pause="${cat.id}" data-paused="${cat.status === 'pausada'}">${cat.status === 'pausada' ? '▶ retomar' : '⏸ pausar'}</button>`
        : '';
      // "ir pra fila": só faz sentido pra quem já saiu da fila de espera
      const queueBtn = cat.status !== 'agendada'
        ? `<button class="icon-btn" data-queue="${cat.id}">↩ ir para a fila</button>`
        : '';
      card.innerHTML = `
        <div class="admin-cat-head" data-toggle="${cat.id}">
          <div class="admin-cat-thumb" ${thumb}></div>
          <div class="admin-cat-title">
            <strong>${escapeHtml(cat.name)}</strong>
            <span>${cat.options_count} opç${cat.options_count === 1 ? 'ão' : 'ões'}</span>
          </div>
          <span class="badge ${cat.status}">${cat.status}</span>
          ${cat.live ? `<span class="badge live">● ao vivo</span>` : ''}
          <div class="admin-cat-actions">
            ${pauseBtn}
            ${queueBtn}
            <button class="icon-btn" data-reset-votes="${cat.id}">zerar votos</button>
            <button class="icon-btn" data-edit="${cat.id}">editar</button>
            <button class="icon-btn danger" data-delete="${cat.id}">excluir</button>
          </div>
        </div>
        <div class="admin-cat-body" id="cat-body-${cat.id}"></div>
      `;
      els.catList.appendChild(card);
    });

    els.catList.querySelectorAll('[data-toggle]').forEach((head) => {
      head.addEventListener('click', (e) => {
        if (e.target.closest('.admin-cat-actions')) return;
        toggleCategoryBody(head.dataset.toggle);
      });
    });
    els.catList.querySelectorAll('[data-edit]').forEach((btn) => {
      btn.addEventListener('click', () => openCategoryModal(btn.dataset.edit));
    });
    els.catList.querySelectorAll('[data-delete]').forEach((btn) => {
      btn.addEventListener('click', () => deleteCategory(btn.dataset.delete));
    });
    els.catList.querySelectorAll('[data-pause]').forEach((btn) => {
      btn.addEventListener('click', () => toggleCategoryPause(btn.dataset.pause, btn.dataset.paused === 'true'));
    });
    els.catList.querySelectorAll('[data-queue]').forEach((btn) => {
      btn.addEventListener('click', () => sendToQueue(btn.dataset.queue));
    });
    els.catList.querySelectorAll('[data-reset-votes]').forEach((btn) => {
      btn.addEventListener('click', () => resetCategoryVotes(btn.dataset.resetVotes));
    });
  }

  async function toggleCategoryPause(id, isPaused) {
    try {
      await api(`/admin/categories/${id}/pause`, { method: 'POST', body: JSON.stringify({ paused: !isPaused }) });
      showToast(isPaused ? 'Votação retomada!' : 'Votação pausada!');
      await loadCategoriesAdmin();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function sendToQueue(id) {
    const cat = categoriesCache.find((c) => c.id === id);
    try {
      await api(`/admin/categories/${id}/queue`, { method: 'POST' });
      showToast(`"${cat ? cat.name : 'Categoria'}" voltou pra fila de espera.`);
      await loadCategoriesAdmin();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function startCountdown(id) {
    const minutes = Number($(`countdown-minutes-${id}`).value) || 0;
    const seconds = Number($(`countdown-seconds-${id}`).value) || 0;
    const totalMs = (minutes * 60 + seconds) * 1000;
    if (totalMs <= 0) {
      showToast('Digite quanto tempo a votação deve durar', true);
      return;
    }
    const endsAt = new Date(Date.now() + totalMs).toISOString();
    const durationLabel = [
      minutes > 0 ? `${minutes} min` : null,
      seconds > 0 ? `${seconds}s` : null,
    ].filter(Boolean).join(' ');
    try {
      // abre a categoria agora (limpa qualquer agendamento futuro de início e
      // despausa), com o prazo de encerramento calculado a partir do tempo digitado
      await api(`/admin/categories/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: 'aberta', starts_at: null, ends_at: endsAt, paused: false }),
      });
      showToast(`Votação aberta por ${durationLabel}!`);
      await loadCategoriesAdmin();
      await refreshOpenBody();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function cancelCountdown(id) {
    try {
      await api(`/admin/categories/${id}`, { method: 'PUT', body: JSON.stringify({ ends_at: null }) });
      showToast('Prazo removido — a categoria fica aberta até você encerrar manualmente.');
      await loadCategoriesAdmin();
      await refreshOpenBody();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function resetCategoryVotes(id) {
    const cat = categoriesCache.find((c) => c.id === id);
    if (!confirm(`Zerar todos os votos de "${cat ? cat.name : 'esta categoria'}"? Essa ação não pode ser desfeita.`)) return;
    try {
      await api(`/admin/categories/${id}/reset-votes`, { method: 'POST' });
      showToast('Votos zerados!');
      await loadCategoriesAdmin();
      await refreshOpenBody();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function toggleCategoryBody(id) {
    const body = $(`cat-body-${id}`);
    const isOpen = body.classList.contains('open');
    document.querySelectorAll('.admin-cat-body.open').forEach((b) => b.classList.remove('open'));
    if (isOpen) { openCatId = null; return; }
    body.classList.add('open');
    openCatId = id;
    body.innerHTML = `<div class="loading-state"><div class="spinner"></div>Carregando opções…</div>`;
    await renderCategoryBody(id, body);
  }

  async function renderCategoryBody(id, body) {
    const cat = categoriesCache.find((c) => c.id === id);
    try {
      const detail = await api(`/admin/categories/${id}/results`).catch(() => null);
      const options = await fetch(`${API}/categories/${id}`).then((r) => r.json()).then((d) => d.options || []);

      const optionsHtml = options.map((o) => {
        const thumb = o.image_url ? `style="background-image:url('${o.image_url}')"` : '';
        return `
          <div class="option-admin-row" data-option="${o.id}">
            <div class="admin-cat-thumb" ${thumb}></div>
            <input type="text" value="${escapeHtml(o.name)}" data-option-name="${o.id}" />
            <label class="upload-label">
              <input type="file" accept="image/*" hidden data-option-image="${o.id}" />
              <span class="icon-btn">imagem</span>
            </label>
            <button class="icon-btn danger" data-option-delete="${o.id}">✕</button>
          </div>
        `;
      }).join('');

      let resultsHtml = '';
      if (detail && detail.total_votes >= 0) {
        resultsHtml = `
          <div class="results-mini">
            <h4>Apuração em tempo real · ${detail.total_votes} voto${detail.total_votes === 1 ? '' : 's'}</h4>
            ${detail.results.map((r) => `
              <div class="result-row" style="margin-bottom:0.6rem">
                <div class="result-top"><span class="result-name">${escapeHtml(r.name)}</span><span class="result-pct">${r.percent}%</span></div>
                <div class="result-bar-track"><div class="result-bar-fill" style="width:${r.percent}%"></div></div>
                <div class="result-votes">${r.votes} voto${r.votes === 1 ? '' : 's'}</div>
              </div>
            `).join('')}
          </div>
        `;
      }

      const now = Date.now();
      const endsMs = cat.ends_at ? new Date(cat.ends_at).getTime() : null;
      const countdownStatusHtml = endsMs
        ? (endsMs > now
            ? `<span class="ticket-desc">prazo atual: encerra às ${new Date(endsMs).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>`
            : `<span class="ticket-desc">prazo já venceu</span>`)
        : `<span class="ticket-desc">sem prazo definido — fica aberta até você encerrar manualmente</span>`;

      body.innerHTML = `
        <div class="cat-image-row">
          <div class="admin-cat-thumb" ${cat.image_url ? `style="background-image:url('${cat.image_url}')"` : ''}></div>
          <label class="upload-label">
            <input type="file" accept="image/*" hidden id="cat-image-${id}" />
            <span class="btn btn-ghost">Trocar imagem da categoria</span>
          </label>
        </div>
        <div class="countdown-admin-row">
          <label>Encerrar em
            <input type="number" min="0" step="1" placeholder="min" id="countdown-minutes-${id}" />
          </label>
          <label>
            <input type="number" min="0" max="59" step="1" placeholder="seg" id="countdown-seconds-${id}" />
          </label>
          <button class="btn btn-ghost" id="countdown-start-${id}">▶ iniciar votação com esse prazo</button>
          ${cat.ends_at ? `<button class="icon-btn danger" id="countdown-cancel-${id}">cancelar prazo</button>` : ''}
          ${countdownStatusHtml}
        </div>
        <div class="options-admin-list">${optionsHtml || '<p class="ticket-desc">Nenhuma opção ainda.</p>'}</div>
        <div class="add-option-row">
          <input type="text" placeholder="Nome da nova opção" id="new-option-name-${id}" />
          <button class="btn btn-ghost" id="add-option-btn-${id}">+ adicionar</button>
        </div>
        ${resultsHtml}
      `;

      $(`cat-image-${id}`).addEventListener('change', (e) => uploadCategoryImage(id, e.target.files[0], e.target));
      $(`countdown-start-${id}`).addEventListener('click', () => startCountdown(id));
      $(`countdown-minutes-${id}`).addEventListener('keydown', (e) => { if (e.key === 'Enter') startCountdown(id); });
      $(`countdown-seconds-${id}`).addEventListener('keydown', (e) => { if (e.key === 'Enter') startCountdown(id); });
      if (cat.ends_at) {
        $(`countdown-cancel-${id}`).addEventListener('click', () => cancelCountdown(id));
      }

      body.querySelectorAll('[data-option-name]').forEach((input) => {
        input.addEventListener('blur', () => updateOptionName(input.dataset.optionName, input.value));
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
      });
      body.querySelectorAll('[data-option-image]').forEach((input) => {
        input.addEventListener('change', (e) => uploadOptionImage(input.dataset.optionImage, e.target.files[0], e.target));
      });
      body.querySelectorAll('[data-option-delete]').forEach((btn) => {
        btn.addEventListener('click', () => deleteOption(btn.dataset.optionDelete));
      });
      $(`add-option-btn-${id}`).addEventListener('click', () => addOption(id));
      $(`new-option-name-${id}`).addEventListener('keydown', (e) => { if (e.key === 'Enter') addOption(id); });
    } catch (err) {
      body.innerHTML = `<p class="ticket-desc">${escapeHtml(err.message)}</p>`;
    }
  }

  async function refreshOpenBody() {
    if (!openCatId) return;
    const body = $(`cat-body-${openCatId}`);
    if (body) await renderCategoryBody(openCatId, body);
  }

  // ===== CATEGORIAS: CRUD =====
  els.newCatBtn.addEventListener('click', () => openCategoryModal(null));

  function openCategoryModal(id) {
    els.catFormMsg.textContent = '';
    if (id) {
      const cat = categoriesCache.find((c) => c.id === id);
      els.modalTitle.textContent = 'Editar categoria';
      $('category-id').value = cat.id;
      $('category-name').value = cat.name;
      $('category-description').value = cat.description || '';
      $('category-status').value = cat.status;
      $('category-order').value = cat.display_order || 0;
      $('category-starts').value = toLocalInput(cat.starts_at);
      $('category-ends').value = toLocalInput(cat.ends_at);
      $('category-card-size').value = cat.card_size || 'medio';
    } else {
      els.modalTitle.textContent = 'Nova categoria';
      els.catForm.reset();
      $('category-id').value = '';
      $('category-order').value = 0;
      $('category-card-size').value = 'medio';
    }
    els.modal.classList.add('open');
  }

  function toLocalInput(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  els.modalClose.addEventListener('click', () => els.modal.classList.remove('open'));
  // só fecha se o clique começou E terminou no fundo — arrastar pra selecionar
  // um texto e soltar fora do modal não fecha mais
  let pressedOnOverlay = false;
  els.modal.addEventListener('mousedown', (e) => { pressedOnOverlay = e.target === els.modal; });
  els.modal.addEventListener('click', (e) => {
    if (pressedOnOverlay && e.target === els.modal) els.modal.classList.remove('open');
  });

  els.catForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('category-id').value;
    const payload = {
      name: $('category-name').value.trim(),
      description: $('category-description').value.trim(),
      status: $('category-status').value,
      display_order: Number($('category-order').value) || 0,
      starts_at: $('category-starts').value ? new Date($('category-starts').value).toISOString() : null,
      ends_at: $('category-ends').value ? new Date($('category-ends').value).toISOString() : null,
      card_size: $('category-card-size').value,
    };
    const btn = $('category-save-btn');
    btn.disabled = true;
    try {
      if (id) {
        await api(`/admin/categories/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await api('/admin/categories', { method: 'POST', body: JSON.stringify(payload) });
      }
      els.modal.classList.remove('open');
      showToast('Categoria salva!');
      await loadCategoriesAdmin();
    } catch (err) {
      els.catFormMsg.textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });

  async function deleteCategory(id) {
    if (!confirm('Excluir esta categoria e todas as suas opções e votos? Essa ação não pode ser desfeita.')) return;
    try {
      await api(`/admin/categories/${id}`, { method: 'DELETE' });
      showToast('Categoria excluída');
      await loadCategoriesAdmin();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function uploadCategoryImage(id, file, inputEl) {
    if (!file) return;
    try {
      const fd = new FormData();
      fd.append('image', file);
      await api(`/admin/categories/${id}/image`, { method: 'POST', body: fd });
      showToast('Imagem da categoria atualizada!');
      await loadCategoriesAdmin({ silent: true });
    } catch (err) {
      console.error('Falha ao enviar imagem da categoria:', err);
      showToast(err.message, true);
    } finally {
      if (inputEl) inputEl.value = '';
    }
  }

  // ===== OPÇÕES: CRUD =====
  async function addOption(categoryId) {
    const input = $(`new-option-name-${categoryId}`);
    const name = input.value.trim();
    if (!name) return;
    input.disabled = true;
    try {
      await api('/admin/options', { method: 'POST', body: JSON.stringify({ category_id: categoryId, name }) });
      showToast('Opção adicionada!');
      openCatId = categoryId;
      await loadCategoriesAdmin({ silent: true });
      // devolve o foco pro campo de nova opção pra permitir adicionar várias seguidas
      const freshInput = $(`new-option-name-${categoryId}`);
      if (freshInput) freshInput.focus();
    } catch (err) {
      showToast(err.message, true);
    } finally {
      input.disabled = false;
    }
  }

  async function updateOptionName(id, name) {
    if (!name.trim()) return;
    try {
      await api(`/admin/options/${id}`, { method: 'PUT', body: JSON.stringify({ name: name.trim() }) });
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function uploadOptionImage(id, file, inputEl) {
    if (!file) return;
    try {
      const fd = new FormData();
      fd.append('image', file);
      await api(`/admin/options/${id}/image`, { method: 'POST', body: fd });
      showToast('Imagem da opção atualizada!');
      await refreshOpenBody();
    } catch (err) {
      console.error('Falha ao enviar imagem da opção:', err);
      showToast(err.message, true);
    } finally {
      if (inputEl) inputEl.value = '';
    }
  }

  async function deleteOption(id) {
    if (!confirm('Excluir esta opção e todos os votos associados?')) return;
    try {
      await api(`/admin/options/${id}`, { method: 'DELETE' });
      showToast('Opção excluída');
      await loadCategoriesAdmin({ silent: true });
    } catch (err) {
      showToast(err.message, true);
    }
  }

  checkSession();
  if (!token) els.authScreen.style.display = 'flex';

  // =====================================================
  // DASHBOARD AO VIVO (link com token)
  // =====================================================
  function buildDashboardUrl(dashToken) {
    return `${window.location.origin}/dashboard.html?token=${dashToken}`;
  }

  async function loadDashboardLink() {
    try {
      const data = await api('/admin/dashboard-token');
      $('dashboard-link').value = buildDashboardUrl(data.token);
    } catch (err) {
      showToast(err.message, true);
    }
  }

  $('dashboard-link-copy').addEventListener('click', async () => {
    const input = $('dashboard-link');
    input.select();
    try {
      await navigator.clipboard.writeText(input.value);
      showToast('Link copiado!');
    } catch {
      document.execCommand('copy');
      showToast('Link copiado!');
    }
  });

  $('dashboard-token-regenerate').addEventListener('click', async () => {
    if (!confirm('Isso invalida o link atual (qualquer fonte de OBS usando ele para de funcionar). Continuar?')) return;
    try {
      const data = await api('/admin/dashboard-token/regenerate', { method: 'POST' });
      $('dashboard-link').value = buildDashboardUrl(data.token);
      showToast('Novo link gerado!');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // =====================================================
  // TWITCH: VOTAÇÃO PELO CHAT
  // =====================================================
  let twitchConfigCache = {};

  function updateTwitchStatusBadge(live) {
    const badge = $('twitch-status-badge');
    const text = $('twitch-status-text');
    badge.classList.remove('connected', 'error');
    if (live && live.connected) {
      badge.classList.add('connected');
      text.textContent = `conectado ao canal ${live.channel}`;
    } else if (live && live.lastError) {
      badge.classList.add('error');
      text.textContent = `desconectado (${live.lastError})`;
    } else {
      text.textContent = 'desconectado';
    }
  }

  async function loadTwitchConfig() {
    try {
      const data = await api('/admin/twitch-config');
      twitchConfigCache = data;
      $('twitch-username').value = data.bot_username || '';
      $('twitch-channel').value = data.channel_name || '';
      $('twitch-token').placeholder = data.has_token ? 'já configurado — deixe em branco pra manter' : 'cole o token OAuth aqui';
      $('twitch-reply').checked = !!data.reply_in_chat;
      updateTwitchStatusBadge(data.live);
    } catch (err) {
      showToast(err.message, true);
    }
  }

  $('twitch-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('twitch-form-msg');
    msg.textContent = '';
    const payload = {
      bot_username: $('twitch-username').value.trim(),
      channel_name: $('twitch-channel').value.trim().replace(/^@/, ''),
      reply_in_chat: $('twitch-reply').checked,
    };
    const tokenVal = $('twitch-token').value.trim();
    if (tokenVal) payload.oauth_token = tokenVal;

    try {
      const data = await api('/admin/twitch-config', { method: 'PUT', body: JSON.stringify(payload) });
      twitchConfigCache = { ...twitchConfigCache, ...data };
      $('twitch-token').value = '';
      $('twitch-token').placeholder = data.has_token ? 'já configurado — deixe em branco pra manter' : 'cole o token OAuth aqui';
      showToast('Configuração salva!');
    } catch (err) {
      msg.textContent = err.message;
    }
  });

  $('twitch-connect-btn').addEventListener('click', async () => {
    const btn = $('twitch-connect-btn');
    btn.disabled = true;
    btn.textContent = 'Conectando…';
    try {
      const data = await api('/admin/twitch-config/connect', { method: 'POST' });
      updateTwitchStatusBadge(data.live);
      showToast('Bot conectado ao chat!');
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Conectar bot';
    }
  });

  $('twitch-disconnect-btn').addEventListener('click', async () => {
    try {
      await api('/admin/twitch-config/disconnect', { method: 'POST' });
      updateTwitchStatusBadge({ connected: false });
      showToast('Bot desconectado');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  checkSession();
  if (!token) els.authScreen.style.display = 'flex';
})();
