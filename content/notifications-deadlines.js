/**
 * Forlabs Helper — Notifications & Deadlines Module
 * - Feature #2: Teacher reply notifications on F5 without server load + Bell button + Auto-open chat modal
 * - Feature #3: 1-2 day deadline alerts in Notifications Bell
 * - Feature #5: 1-2 day deadline badges directly on Schedule grid cells
 * Each feature has its own independent toggle switch.
 */

(function () {
  'use strict';

  const AUTO_OPEN_CHAT_SS = 'forlabs_auto_open_chat_v1';
  const BELL_BTN_ID = 'forlabs-notifications-btn';
  const PANEL_ID = 'forlabs-notifications-panel';

  const SVG_BELL = `<svg class="fl-bell-svg" viewBox="0 0 24 24"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>`;

  const state = {
    teacherNotifications: true,
    deadlineNotifications: true,
    scheduleDeadlines: true,
    isPanelOpen: false,
    isLoading: false,
    data: null,
    observer: null,
    renderTimer: null,
    autoOpenInProgress: false,
    hasTriggeredInitialScan: false
  };

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getDisplaySubject(studyId, origName) {
    if (window.ForlabsSubjectRenames && window.ForlabsSubjectRenames.getDisplayName) {
      return window.ForlabsSubjectRenames.getDisplayName(studyId, origName);
    }
    return origName;
  }

  function formatDaysLeftLabel(daysLeft) {
    if (daysLeft <= 0) return 'Сегодня';
    if (daysLeft === 1) return 'Остался 1 день';
    return 'Осталось 2 дня';
  }

  function formatDaysLeftShort(daysLeft) {
    if (daysLeft <= 0) return 'сегодня';
    if (daysLeft === 1) return '1 дн.';
    return '2 дн.';
  }

  function pluralizeRu(n, one, few, many) {
    const abs = Math.abs(n) % 100;
    const last = abs % 10;
    if (abs > 10 && abs < 20) return many;
    if (last > 1 && last < 5) return few;
    if (last === 1) return one;
    return many;
  }

  function needsBell() {
    return state.teacherNotifications || state.deadlineNotifications;
  }

  function needsAnyScan() {
    return state.teacherNotifications || state.deadlineNotifications || state.scheduleDeadlines;
  }

  function getVisibleTeacherMessages() {
    if (!state.teacherNotifications || !state.data) return [];
    return state.data.teacherMessages || [];
  }

  function getVisibleDeadlineNotifs() {
    if (!state.deadlineNotifications || !state.data) return [];
    return state.data.upcomingDeadlines || [];
  }

  function getScheduleUpcomingDeadlines() {
    if (!state.scheduleDeadlines || !state.data) return [];
    return state.data.upcomingDeadlines || [];
  }

  // =========================================================================
  // 1. Header Bell Injection & Notification Panel
  // =========================================================================
  function syncBellButton() {
    const existing = document.getElementById(BELL_BTN_ID);
    if (!needsBell()) {
      if (existing) {
        existing.remove();
        window.dispatchEvent(new Event('resize'));
      }
      closePanel();
      return;
    }

    const controlBar = document.querySelector('.lm-control-bar');
    if (!controlBar) return;

    let btn = existing;
    if (!btn) {
      btn = document.createElement('span');
      btn.id = BELL_BTN_ID;
      btn.className = 'lm-control-bar-item forlabs-notifications-btn';
      btn.setAttribute('role', 'button');
      btn.setAttribute('tabindex', '0');
      btn.title = 'Уведомления';
      btn.setAttribute('aria-label', 'Уведомления');
      btn.innerHTML = `<span class="fl-bell-inner">${SVG_BELL}</span>`;

      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        togglePanel();
      });

      btn.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          togglePanel();
        }
      });

      // Place cleanly to the left of the theme toggle button (or profile link)
      const themeBtn = controlBar.querySelector('#forlabs-theme-toggle-btn');
      const profileLink = controlBar.querySelector('a[href*="profile"]');
      const anchor = themeBtn || profileLink || controlBar.firstElementChild;
      if (anchor) {
        controlBar.insertBefore(btn, anchor);
      } else {
        controlBar.appendChild(btn);
      }

      // Trigger resize so header nav centers cleanly in Style 3 (header menu)
      window.dispatchEvent(new Event('resize'));
    }

    const msgs = getVisibleTeacherMessages();
    const dls = getVisibleDeadlineNotifs();
    const total = msgs.length + dls.length;

    btn.classList.toggle('fl-bell-loading', state.isLoading);
    btn.classList.toggle('active', state.isPanelOpen);
    btn.title = total > 0 ? `Уведомления (${total})` : 'Уведомления (новых нет)';

    const bellInner = btn.querySelector('.fl-bell-inner') || btn;
    let dot = bellInner.querySelector('.fl-bell-dot');
    if (total > 0) {
      if (!dot) {
        dot = document.createElement('span');
        dot.className = 'fl-bell-dot';
        bellInner.appendChild(dot);
      }
    } else if (dot) {
      dot.remove();
    }
  }

  function closePanel() {
    state.isPanelOpen = false;
    const panel = document.getElementById(PANEL_ID);
    if (panel) panel.remove();
    const btn = document.getElementById(BELL_BTN_ID);
    if (btn) btn.classList.remove('active');
  }

  function togglePanel() {
    if (state.isPanelOpen) {
      closePanel();
    } else {
      openPanel();
    }
  }

  function openPanel() {
    state.isPanelOpen = true;
    renderPanel();
    const btn = document.getElementById(BELL_BTN_ID);
    if (btn) btn.classList.add('active');
  }

  function renderPanel() {
    if (!state.isPanelOpen) return;
    const btn = document.getElementById(BELL_BTN_ID);
    if (!btn) {
      closePanel();
      return;
    }

    let panel = document.getElementById(PANEL_ID);
    if (!panel) {
      panel = document.createElement('div');
      panel.id = PANEL_ID;
      document.body.appendChild(panel);
    }

    // Position neatly under the bell icon
    const rect = btn.getBoundingClientRect();
    const rightOffset = Math.max(12, Math.round(window.innerWidth - rect.right));
    panel.style.top = `${Math.round(rect.bottom + 6)}px`;
    panel.style.right = `${rightOffset}px`;

    const msgs = getVisibleTeacherMessages();
    const dls = getVisibleDeadlineNotifs();
    const total = msgs.length + dls.length;

    let bodyHtml = '';

    if (state.isLoading && !state.data) {
      bodyHtml = `
        <div class="fl-notif-empty">
          <div class="fl-notif-empty-icon"><span class="fa fa-spinner fa-pulse"></span></div>
          <div>Проверяем задания и дедлайны…</div>
        </div>
      `;
    } else if (total === 0) {
      bodyHtml = `
        <div class="fl-notif-empty">
          <div class="fl-notif-empty-icon">${SVG_BELL}</div>
          <div>Новых уведомлений пока нет</div>
        </div>
      `;
    } else {
      if (state.teacherNotifications && msgs.length > 0) {
        bodyHtml += `<div class="fl-notif-section-label">Сообщения от преподавателей (${msgs.length})</div>`;
        bodyHtml += msgs.map((m, i) => {
          const subjectLabel = getDisplaySubject(m.studyId, m.studyName);
          const formattedText = `${subjectLabel} — по заданию ${m.taskName} появилось новое сообщение`;
          return `
            <div class="fl-notif-item" data-notif-type="teacher" data-idx="${i}">
              <div class="fl-notif-avatar"><span class="fa fa-comments-o"></span></div>
              <div class="fl-notif-content">
                <div class="fl-notif-text">${escapeHtml(formattedText)}</div>
                <div class="fl-notif-meta">
                  ${m.lastRepliedAt ? `<span>${escapeHtml(m.lastRepliedAt)}</span>` : ''}
                  <span>• Открыть чат задания</span>
                </div>
              </div>
            </div>
          `;
        }).join('');
      }

      if (state.deadlineNotifications && dls.length > 0) {
        bodyHtml += `<div class="fl-notif-section-label">Ближайшие дедлайны (1–2 дня) (${dls.length})</div>`;
        bodyHtml += dls.map((d, i) => {
          const subjectLabel = getDisplaySubject(d.studyId, d.studyName);
          const isUrgent = d.daysLeft <= 1;
          const badgeLabel = formatDaysLeftLabel(d.daysLeft);
          return `
            <div class="fl-notif-item" data-notif-type="deadline" data-idx="${i}">
              <div class="fl-notif-avatar ${isUrgent ? 'deadline-urgent' : 'deadline-soon'}">
                <span class="fa fa-clock-o"></span>
              </div>
              <div class="fl-notif-content">
                <div class="fl-notif-text"><strong>${escapeHtml(subjectLabel)}</strong> — ${escapeHtml(d.taskName)}</div>
                <div class="fl-notif-meta">
                  <span class="fl-notif-chip ${isUrgent ? 'urgent' : 'soon'}">${escapeHtml(badgeLabel)}</span>
                  <span>до ${escapeHtml(d.dateRu)}</span>
                </div>
              </div>
            </div>
          `;
        }).join('');
      }
    }

    const updatedStr = state.data && state.data.ts
      ? `Проверено в ${new Date(state.data.ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`
      : 'Ожидание проверки';

    panel.innerHTML = `
      <div class="fl-notif-header">
        <div class="fl-notif-title">
          <span>Уведомления</span>
          ${total > 0 ? `<span class="fl-notif-count-pill">${total}</span>` : ''}
        </div>
        <div class="fl-notif-header-actions">
          ${state.teacherNotifications && msgs.length > 0 ? `<button type="button" class="fl-notif-icon-btn" id="fl-notif-read-all" title="Отметить все сообщения прочитанными">Прочитать</button>` : ''}
          <button type="button" class="fl-notif-icon-btn" id="fl-notif-refresh" title="Проверить сейчас">
            <span class="fa fa-refresh ${state.isLoading ? 'fa-spin' : ''}"></span>
          </button>
        </div>
      </div>
      <div class="fl-notif-body">${bodyHtml}</div>
      <div class="fl-notif-footer">
        <span>${escapeHtml(updatedStr)}</span>
        <span>Проверка при F5</span>
      </div>
    `;

    // Wire events
    panel.querySelector('#fl-notif-refresh')?.addEventListener('click', (e) => {
      e.stopPropagation();
      triggerScan(true);
    });

    panel.querySelector('#fl-notif-read-all')?.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (window.ForlabsAPI) {
        await window.ForlabsAPI.markAllTeacherMessagesRead();
      }
    });

    panel.querySelectorAll('.fl-notif-item[data-notif-type="teacher"]').forEach((itemEl) => {
      itemEl.addEventListener('click', async () => {
        const idx = parseInt(itemEl.getAttribute('data-idx'), 10);
        const msg = msgs[idx];
        if (!msg) return;

        if (window.ForlabsAPI) {
          await window.ForlabsAPI.markTeacherMessageRead(msg.id, msg.notifSig);
        }

        // Save auto-open chat directive for the destination task page
        try {
          sessionStorage.setItem(AUTO_OPEN_CHAT_SS, JSON.stringify({
            streamId: String(msg.streamId),
            studyId: String(msg.studyId),
            taskId: String(msg.taskId),
            ts: Date.now()
          }));
        } catch (e) {}

        closePanel();

        const targetPath = `/app/learning/${msg.streamId}/studies/${msg.studyId}/tasks/${msg.taskId}`;
        if (location.pathname === targetPath) {
          tryAutoOpenTaskChat();
        } else {
          window.location.href = msg.url;
        }
      });
    });

    panel.querySelectorAll('.fl-notif-item[data-notif-type="deadline"]').forEach((itemEl) => {
      itemEl.addEventListener('click', () => {
        const idx = parseInt(itemEl.getAttribute('data-idx'), 10);
        const dl = dls[idx];
        if (!dl) return;
        closePanel();
        window.location.href = dl.url;
      });
    });
  }

  // =========================================================================
  // 2. Auto-Open Chat Modal on Task Page + Mark Read When Opened Manually
  // =========================================================================
  function getTaskRouteIds() {
    const m = location.pathname.match(/^\/app\/learning\/(\d+)\/studies\/(\d+)\/tasks\/(\d+)\/?$/);
    if (!m) return null;
    return { streamId: m[1], studyId: m[2], taskId: m[3] };
  }

  function tryAutoOpenTaskChat() {
    const route = getTaskRouteIds();
    if (!route) return;

    // Also if user manually opened the chat dialog on this task page, mark notification read
    if (document.querySelector('.lm-dialog-chat')) {
      if (window.ForlabsAPI) {
        window.ForlabsAPI.markTaskChatOpened(route.studyId, route.taskId);
      }
    }

    if (state.autoOpenInProgress) return;

    let pending = null;
    try {
      const raw = sessionStorage.getItem(AUTO_OPEN_CHAT_SS);
      if (raw) pending = JSON.parse(raw);
    } catch (e) {}

    if (!pending) return;

    // Expire stale requests after 30s
    if (Date.now() - (pending.ts || 0) > 30000) {
      try { sessionStorage.removeItem(AUTO_OPEN_CHAT_SS); } catch (e) {}
      return;
    }

    if (String(pending.taskId) !== String(route.taskId)) return;

    // Wait for Angular to render the "Открыть переписку" / "Написать отклик" button
    const chatBtn = document.querySelector('button[ng-click*="showAssignment"]');
    if (!chatBtn) return;

    // Don't click if chat modal is already open
    if (document.querySelector('.lm-dialog-chat')) {
      try { sessionStorage.removeItem(AUTO_OPEN_CHAT_SS); } catch (e) {}
      return;
    }

    state.autoOpenInProgress = true;
    try { sessionStorage.removeItem(AUTO_OPEN_CHAT_SS); } catch (e) {}

    setTimeout(() => {
      try {
        const btn = document.querySelector('button[ng-click*="showAssignment"]');
        if (btn && !document.querySelector('.lm-dialog-chat')) {
          btn.click();
        }
      } finally {
        state.autoOpenInProgress = false;
      }
    }, 180);
  }

  // =========================================================================
  // 3. Schedule Grid Deadline Badges (Feature #5)
  // =========================================================================
  function isSchedulePage() {
    return /^\/app\/schedule(?:\/\d+)?\/?$/.test(location.pathname);
  }

  function clearScheduleBadges() {
    document.querySelectorAll('.fl-dl-cell-badge').forEach((el) => el.remove());
  }

  function applyScheduleDeadlineBadges() {
    if (!state.scheduleDeadlines) {
      clearScheduleBadges();
      return;
    }
    if (!isSchedulePage()) return;

    const deadlines = getScheduleUpcomingDeadlines();
    const entries = document.querySelectorAll('.fl-schedule .schedule-grid li.schedule-entry');
    if (!entries.length) return;

    if (!deadlines.length) {
      clearScheduleBadges();
      return;
    }

    // Index deadlines by studyId and by normalized subject name
    const byStudyId = new Map();
    const byStudyName = new Map();

    for (const dl of deadlines) {
      const sid = String(dl.studyId);
      if (!byStudyId.has(sid)) byStudyId.set(sid, []);
      byStudyId.get(sid).push(dl);

      const nName = dl.studyNameNorm || (window.ForlabsAPI ? window.ForlabsAPI.normalizeSubjectName(dl.studyName) : dl.studyName.toLowerCase());
      if (nName) {
        if (!byStudyName.has(nName)) byStudyName.set(nName, []);
        byStudyName.get(nName).push(dl);
      }
    }

    entries.forEach((entryEl) => {
      const linkEl = entryEl.querySelector('.schedule-entry__study-name a');
      let studyId = entryEl.dataset.flStudyId || '';
      if (!studyId && linkEl) {
        const href = linkEl.getAttribute('href') || linkEl.getAttribute('ng-href') || '';
        const m = href.match(/\/studies\/(\d+)/);
        if (m) studyId = m[1];
      }

      let matched = studyId ? byStudyId.get(String(studyId)) : null;

      if (!matched) {
        // Fallback: match by original subject name (useful on other views or if link not ready)
        const nameNode = linkEl || entryEl.querySelector('.schedule-entry__study-name span:last-child');
        const origName = entryEl.dataset.flOrigName || nameNode?.dataset?.flOrigName || nameNode?.getAttribute('title') || nameNode?.textContent || '';
        const norm = window.ForlabsAPI ? window.ForlabsAPI.normalizeSubjectName(origName) : origName.trim().toLowerCase();
        if (norm && byStudyName.has(norm)) {
          matched = byStudyName.get(norm);
        }
      }

      let badge = entryEl.querySelector(':scope > .fl-dl-cell-badge');
      if (!matched || !matched.length) {
        if (badge) badge.remove();
        return;
      }

      const soonest = matched[0];
      const isUrgent = soonest.daysLeft <= 1;
      const sig = matched.map((d) => `${d.taskId}:${d.daysLeft}`).join(',');

      if (badge && badge.dataset.sig === sig) return;

      if (!badge) {
        badge = document.createElement('a');
        badge.className = 'fl-dl-cell-badge';
        entryEl.appendChild(badge);
      }

      badge.dataset.sig = sig;
      badge.classList.toggle('fl-dl-urgent', isUrgent);
      badge.href = soonest.url;

      const labelText = matched.length === 1
        ? `Дедлайн (${formatDaysLeftShort(soonest.daysLeft)}): ${soonest.taskName}`
        : `${matched.length} ${pluralizeRu(matched.length, 'дедлайн', 'дедлайна', 'дедлайнов')} (ближ. ${formatDaysLeftShort(soonest.daysLeft)})`;

      const tooltipLines = matched.map(
        (d) => `• ${d.taskName} — ${formatDaysLeftLabel(d.daysLeft)} (до ${d.dateRu})`
      );
      badge.title = `Горящие дедлайны:\n${tooltipLines.join('\n')}`;
      badge.innerHTML = `<span class="fl-dl-dot"></span><span class="fl-dl-text">${escapeHtml(labelText)}</span>`;
    });
  }

  // =========================================================================
  // 4. Scan Coordinator (Runs cleanly on F5 without overloading server)
  // =========================================================================
  async function triggerScan(force = false) {
    if (!needsAnyScan()) return;
    if (!window.ForlabsAPI || !window.ForlabsAPI.isAppAuthenticatedContext()) return;

    state.isLoading = true;
    syncBellButton();
    if (state.isPanelOpen) renderPanel();

    try {
      const data = await window.ForlabsAPI.scanAll({
        force,
        checkComments: state.teacherNotifications
      });
      if (data) {
        state.data = data;
      }
    } finally {
      state.isLoading = false;
      syncBellButton();
      if (state.isPanelOpen) renderPanel();
      applyScheduleDeadlineBadges();
    }
  }

  function scheduleDomSync() {
    if (state.renderTimer) clearTimeout(state.renderTimer);
    state.renderTimer = setTimeout(() => {
      state.renderTimer = null;
      syncBellButton();
      tryAutoOpenTaskChat();
      if (isSchedulePage()) {
        applyScheduleDeadlineBadges();
      }
    }, 80);
  }

  function loadSettingsAndStart() {
    const defaults = {
      teacherNotifications: true,
      deadlineNotifications: true,
      scheduleDeadlines: true
    };

    const applySettings = (cfg) => {
      const prevNeedsScan = needsAnyScan();
      state.teacherNotifications = Boolean(cfg.teacherNotifications);
      state.deadlineNotifications = Boolean(cfg.deadlineNotifications);
      state.scheduleDeadlines = Boolean(cfg.scheduleDeadlines);

      syncBellButton();
      if (state.isPanelOpen) renderPanel();
      applyScheduleDeadlineBadges();

      if (needsAnyScan() && (!state.hasTriggeredInitialScan || !prevNeedsScan)) {
        state.hasTriggeredInitialScan = true;
        // Slight delay on F5 so Angular finishes initial critical page render first
        setTimeout(() => triggerScan(false), 650);
      }
    };

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(defaults, applySettings);

      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;
        let touched = false;
        const next = {
          teacherNotifications: state.teacherNotifications,
          deadlineNotifications: state.deadlineNotifications,
          scheduleDeadlines: state.scheduleDeadlines
        };
        if ('teacherNotifications' in changes) {
          next.teacherNotifications = Boolean(changes.teacherNotifications.newValue);
          touched = true;
        }
        if ('deadlineNotifications' in changes) {
          next.deadlineNotifications = Boolean(changes.deadlineNotifications.newValue);
          touched = true;
        }
        if ('scheduleDeadlines' in changes) {
          next.scheduleDeadlines = Boolean(changes.scheduleDeadlines.newValue);
          touched = true;
        }
        if (touched) applySettings(next);
      });
    } else {
      applySettings(defaults);
    }
  }

  function init() {
    if (window.ForlabsAPI) {
      window.ForlabsAPI.onUpdate((data) => {
        state.data = data;
        syncBellButton();
        if (state.isPanelOpen) renderPanel();
        applyScheduleDeadlineBadges();
      });
    }

    // Re-render notification text if user renames a subject
    window.addEventListener('forlabs-renames-updated', () => {
      if (state.isPanelOpen) renderPanel();
      applyScheduleDeadlineBadges();
    });

    // Close panel on outside click or ESC
    document.addEventListener('click', (e) => {
      if (!state.isPanelOpen) return;
      const panel = document.getElementById(PANEL_ID);
      const btn = document.getElementById(BELL_BTN_ID);
      if (panel && !panel.contains(e.target) && btn && !btn.contains(e.target)) {
        closePanel();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.isPanelOpen) closePanel();
    });

    window.addEventListener('resize', () => {
      if (state.isPanelOpen) renderPanel();
    });

    const startDomWatch = () => {
      loadSettingsAndStart();

      if (!state.observer) {
        state.observer = new MutationObserver((mutations) => {
          const hasExternal = mutations.some((m) => {
            const el = m.target && m.target.nodeType === 1 ? m.target : m.target?.parentElement;
            return !(el && el.closest('#forlabs-notifications-panel, #forlabs-notifications-btn, .fl-dl-cell-badge'));
          });
          if (hasExternal) scheduleDomSync();
        });
        state.observer.observe(document.body || document.documentElement, {
          childList: true,
          subtree: true
        });
      }
      scheduleDomSync();
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startDomWatch, { once: true });
    } else {
      startDomWatch();
    }
  }

  init();
})();
