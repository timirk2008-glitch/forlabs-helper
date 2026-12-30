/**
 * Forlabs Helper — Schedule & Subjects Customization Module (Feature #1)
 * - Customizes user's own schedule AND other groups' schedules
 * - Checks server schedule signature on open; resets saved customization for that schedule if updated on server
 * - Hide cells (eye button), inner border color, translucent fill color, short note (<=50 chars), rename subject
 * - Reset button (curved arrow) appears on every customized cell/row
 * - Subject renames automatically sync between Schedule page and Subjects page
 * - Analogous customization on the Subjects page list
 */

(function () {
  'use strict';

  const STORAGE_DATA_KEY = 'forlabs_schedule_custom_data_v1';
  const STORAGE_ENABLED_KEY = 'forlabs_schedule_customizer_enabled';
  const HTML_CLASS = 'forlabs-schedule-customizer';
  const HIDE_COMPLETELY_CLASS = 'forlabs-sc-hide-completely';

  const COLOR_PRESETS = [
    { id: 'red',    label: 'Красный',     hex: '#ef4444', fill: 'rgba(239, 68, 68, 0.20)' },
    { id: 'orange', label: 'Оранжевый',   hex: '#f97316', fill: 'rgba(249, 115, 22, 0.20)' },
    { id: 'amber',  label: 'Жёлтый',      hex: '#eab308', fill: 'rgba(234, 179, 8, 0.20)' },
    { id: 'green',  label: 'Зелёный',     hex: '#22c55e', fill: 'rgba(34, 197, 94, 0.20)' },
    { id: 'cyan',   label: 'Бирюзовый',   hex: '#06b6d4', fill: 'rgba(6, 182, 212, 0.20)' },
    { id: 'blue',   label: 'Синий',       hex: '#3b82f6', fill: 'rgba(59, 130, 246, 0.20)' },
    { id: 'purple', label: 'Фиолетовый',  hex: '#8b5cf6', fill: 'rgba(139, 92, 246, 0.22)' },
    { id: 'pink',   label: 'Розовый',     hex: '#ec4899', fill: 'rgba(236, 72, 153, 0.20)' },
    { id: 'slate',  label: 'Серый',       hex: '#94a3b8', fill: 'rgba(148, 163, 184, 0.22)' }
  ];

  const SVG_EYE = `<svg viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
  const SVG_EYE_OFF = `<svg viewBox="0 0 24 24"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;
  const SVG_PENCIL = `<svg viewBox="0 0 24 24"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>`;
  const SVG_UNDO = `<svg viewBox="0 0 24 24"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>`;

  const state = {
    enabled: false,
    hideCompletely: false,
    data: {
      schedules: {},     // { [scheduleKey]: { serverHash, cells: { [cellKey]: { hidden, border, fill, note } } } }
      subjects: {},      // { [subjectRowKey]: { hidden, border, fill, note } }
      renamesById: {},   // { [studyId]: "New Name" }
      renamesByName: {}  // { [normalizedOrigName]: "New Name" }
    },
    lastCheckedBySchedule: new Map(),
    lastPath: '',
    renderTimer: null,
    activePopoverTarget: null,
    observer: null
  };

  function normName(name) {
    if (window.ForlabsAPI && window.ForlabsAPI.normalizeSubjectName) {
      return window.ForlabsAPI.normalizeSubjectName(name);
    }
    return String(name || '').replace(/^\[\d+\]\s*/, '').replace(/^\d{4,6}\s+/, '').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getPresetById(id) {
    return COLOR_PRESETS.find((p) => p.id === id) || null;
  }

  async function loadData() {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      const res = await new Promise((resolve) => {
        chrome.storage.local.get({ [STORAGE_DATA_KEY]: null, scheduleCustomization: true }, resolve);
      });
      if (res[STORAGE_DATA_KEY]) {
        const d = res[STORAGE_DATA_KEY];
        state.data = {
          schedules: d.schedules || {},
          subjects: d.subjects || {},
          renamesById: d.renamesById || {},
          renamesByName: d.renamesByName || {}
        };
      }
      setEnabled(Boolean(res.scheduleCustomization), true);
    }
  }

  function saveData() {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ [STORAGE_DATA_KEY]: state.data });
    }
    // Broadcast custom event so notifications/deadlines can also display renamed subjects
    window.dispatchEvent(new CustomEvent('forlabs-renames-updated'));
  }

  function getRenamedSubject(studyId, origName) {
    if (studyId && state.data.renamesById[String(studyId)]) {
      return state.data.renamesById[String(studyId)];
    }
    const nk = normName(origName);
    if (nk && state.data.renamesByName[nk]) {
      return state.data.renamesByName[nk];
    }
    return '';
  }

  function setRenamedSubject(studyId, origName, newName) {
    const clean = String(newName || '').trim();
    const nk = normName(origName);
    if (!clean) {
      if (studyId) delete state.data.renamesById[String(studyId)];
      if (nk) delete state.data.renamesByName[nk];
    } else {
      if (studyId) state.data.renamesById[String(studyId)] = clean;
      if (nk) state.data.renamesByName[nk] = clean;
    }
    saveData();
  }

  // Expose helper globally so Notifications/Deadlines modules automatically show user's renamed subjects!
  window.ForlabsSubjectRenames = {
    getDisplayName(studyId, origName) {
      if (!state.enabled) return origName;
      return getRenamedSubject(studyId, origName) || origName;
    }
  };

  function showToast(text) {
    const existing = document.querySelector('.fl-sc-toast');
    if (existing) existing.remove();
    const el = document.createElement('div');
    el.className = 'fl-sc-toast';
    el.textContent = text;
    document.body.appendChild(el);
    setTimeout(() => {
      if (el.parentNode) el.remove();
    }, 4500);
  }

  // =========================================================================
  // Schedule Route Detection & Server Update Check
  // =========================================================================
  function getScheduleRouteInfo() {
    const m = location.pathname.match(/^\/app\/schedule(?:\/(\d+))?\/?$/);
    if (!m) return null;
    const streamId = m[1] ? parseInt(m[1], 10) : 0;
    return { streamId, scheduleKey: `sched_${streamId}` };
  }

  function getSubjectsRouteInfo() {
    const m = location.pathname.match(/^\/app\/learning\/(\d+)\/studies\/?$/);
    if (!m) return null;
    return { streamId: parseInt(m[1], 10) };
  }

  async function checkScheduleServerVersion(streamId, scheduleKey) {
    if (!state.enabled || !window.ForlabsAPI) return;
    const now = Date.now();
    const lastChecked = state.lastCheckedBySchedule.get(scheduleKey) || 0;
    if (now - lastChecked < 60000) return;
    state.lastCheckedBySchedule.set(scheduleKey, now);

    try {
      const serverSched = await window.ForlabsAPI.fetchSchedule(streamId, false);
      if (!serverSched || !serverSched.signature) return;

      const saved = state.data.schedules[scheduleKey];
      if (saved && saved.serverHash && saved.serverHash !== serverSched.signature) {
        const hadCustomizations = saved.cells && Object.keys(saved.cells).length > 0;
        state.data.schedules[scheduleKey] = {
          serverHash: serverSched.signature,
          updatedAt: Date.now(),
          cells: {}
        };
        saveData();
        if (hadCustomizations) {
          showToast('Расписание обновилось на сервере — сохранённая кастомизация для этой группы сброшена.');
        }
        scheduleApply();
      } else if (!saved) {
        state.data.schedules[scheduleKey] = {
          serverHash: serverSched.signature,
          updatedAt: Date.now(),
          cells: {}
        };
        saveData();
      }
    } catch (e) {
      // Non-fatal
    }
  }

  function getCellConfig(scheduleKey, cellKey) {
    return state.data.schedules[scheduleKey]?.cells?.[cellKey] || {};
  }

  function updateCellConfig(scheduleKey, cellKey, patch) {
    if (!state.data.schedules[scheduleKey]) {
      state.data.schedules[scheduleKey] = { serverHash: '', updatedAt: Date.now(), cells: {} };
    }
    if (!state.data.schedules[scheduleKey].cells) {
      state.data.schedules[scheduleKey].cells = {};
    }
    const prev = state.data.schedules[scheduleKey].cells[cellKey] || {};
    const next = { ...prev, ...patch };
    if (!next.hidden) delete next.hidden;
    if (!next.border) delete next.border;
    if (!next.fill) delete next.fill;
    if (!next.note || !String(next.note).trim()) delete next.note;

    if (Object.keys(next).length === 0) {
      delete state.data.schedules[scheduleKey].cells[cellKey];
    } else {
      state.data.schedules[scheduleKey].cells[cellKey] = next;
    }
    saveData();
  }

  function getSubjectRowConfig(rowKey) {
    return state.data.subjects[rowKey] || {};
  }

  function updateSubjectRowConfig(rowKey, patch) {
    const prev = state.data.subjects[rowKey] || {};
    const next = { ...prev, ...patch };
    if (!next.hidden) delete next.hidden;
    if (!next.border) delete next.border;
    if (!next.fill) delete next.fill;
    if (!next.note || !String(next.note).trim()) delete next.note;

    if (Object.keys(next).length === 0) {
      delete state.data.subjects[rowKey];
    } else {
      state.data.subjects[rowKey] = next;
    }
    saveData();
  }

  function isCellTouched(cfg, studyId, origName) {
    return Boolean(
      cfg.hidden ||
      cfg.border ||
      cfg.fill ||
      (cfg.note && cfg.note.trim()) ||
      getRenamedSubject(studyId, origName)
    );
  }

  // =========================================================================
  // Apply Customization to Schedule Page
  // =========================================================================
  function getActiveWeekKey() {
    const activeBtn = document.querySelector('.fl-schedule .schedule-selector .btn-group .btn.active');
    if (activeBtn) {
      const txt = (activeBtn.textContent || '').trim().toLowerCase();
      if (txt.includes('верх')) return 'upper';
      if (txt.includes('ниж')) return 'lower';
      return txt.slice(0, 12);
    }
    return 'week';
  }

  function extractStudyIdFromHref(href) {
    if (!href) return '';
    const m = String(href).match(/\/studies\/(\d+)/);
    return m ? m[1] : '';
  }

  function applySchedulePage() {
    const route = getScheduleRouteInfo();
    if (!route) return;

    const grid = document.querySelector('.fl-schedule .schedule-grid');
    if (!grid) return;

    // Trigger server update check for this schedule (own or another group)
    checkScheduleServerVersion(route.streamId, route.scheduleKey);

    const weekKey = getActiveWeekKey();
    const headerDays = grid.querySelectorAll('.fl-week-col.fl-week-header').length || 6;
    const gridChildren = Array.from(grid.children);

    let hiddenCount = 0;
    let touchedCount = 0;

    gridChildren.forEach((child, idx) => {
      if (!child.classList.contains('fl-week-col') || child.classList.contains('fl-week-header')) {
        return;
      }
      // Columns per row = 1 time col + headerDays week cols
      const colsPerRow = headerDays + 1;
      const bodyIdx = idx - colsPerRow;
      const rowIdx = Math.floor(bodyIdx / colsPerRow);
      const dayIdx = (bodyIdx % colsPerRow) - 1;

      const entries = child.querySelectorAll('ul.schedule-entries > li.schedule-entry');
      entries.forEach((entryEl) => {
        const nameWrap = entryEl.querySelector('.schedule-entry__study-name');
        if (!nameWrap) return;

        // Target node containing the actual subject title
        const linkEl = nameWrap.querySelector('a');
        let titleNode = linkEl;
        if (!titleNode) {
          // For other groups' schedules: <span ng-if="!meta.is_own" ng-bind="entry.study_name">
          const spans = Array.from(nameWrap.querySelectorAll(':scope > span'));
          titleNode = spans.find((sp) => !/^\[\d+\]$/.test((sp.textContent || '').trim())) || spans[spans.length - 1];
        }
        if (!titleNode) return;

        // Capture authentic original name once Angular has populated text
        if (!titleNode.dataset.flOrigName) {
          const origAttr = (titleNode.getAttribute('title') || '').trim();
          const rawText = (titleNode.textContent || '').trim();
          const candidate = origAttr || rawText;
          if (!candidate) return;
          titleNode.dataset.flOrigName = candidate;
        }
        const origName = titleNode.dataset.flOrigName;
        const studyId = linkEl ? extractStudyIdFromHref(linkEl.getAttribute('href') || linkEl.getAttribute('ng-href')) : '';
        const subgroupSpan = Array.from(nameWrap.querySelectorAll(':scope > span')).find((sp) => /^\[\d+\]$/.test((sp.textContent || '').trim()));
        const subgroup = subgroupSpan ? subgroupSpan.textContent.trim() : '';
        const hourText = (entryEl.querySelector('.schedule-entry__hour')?.textContent || `r${rowIdx}`).replace(/\s+/g, '');
        const typeText = (entryEl.querySelector('.schedule-entry__type')?.textContent || '').trim();

        const cellKey = `${weekKey}|d${dayIdx}|${hourText}|${subgroup}|${origName}|${typeText}`;
        entryEl.dataset.flScKey = cellKey;
        entryEl.dataset.flScScheduleKey = route.scheduleKey;
        entryEl.dataset.flStudyId = studyId;
        entryEl.dataset.flOrigName = origName;

        const cfg = getCellConfig(route.scheduleKey, cellKey);
        const renamed = getRenamedSubject(studyId, origName);
        const touched = isCellTouched(cfg, studyId, origName);

        if (cfg.hidden) hiddenCount++;
        if (touched) touchedCount++;

        // 1. Apply subject rename
        const targetDisplay = renamed || origName;
        if (titleNode.textContent !== targetDisplay) {
          titleNode.textContent = targetDisplay;
        }
        titleNode.title = renamed ? `${renamed} (оригинал: ${origName})` : origName;

        // 2. Apply hidden state (transparent empty cell with flat corner eye + reset buttons)
        entryEl.classList.toggle('fl-sc-hidden', Boolean(cfg.hidden));

        // 3. Apply inner border
        const borderPreset = getPresetById(cfg.border);
        if (borderPreset) {
          entryEl.classList.add('fl-sc-bordered');
          entryEl.style.setProperty('--fl-sc-border-color', borderPreset.hex);
        } else {
          entryEl.classList.remove('fl-sc-bordered');
          entryEl.style.removeProperty('--fl-sc-border-color');
        }

        // 4. Apply translucent fill
        const fillPreset = getPresetById(cfg.fill);
        if (fillPreset) {
          entryEl.classList.add('fl-sc-filled');
          entryEl.style.setProperty('--fl-sc-fill-color', fillPreset.fill);
        } else {
          entryEl.classList.remove('fl-sc-filled');
          entryEl.style.removeProperty('--fl-sc-fill-color');
        }

        // 5. Apply short note (up to 50 chars)
        let noteEl = entryEl.querySelector(':scope > .fl-sc-note');
        if (cfg.note && cfg.note.trim()) {
          if (!noteEl) {
            noteEl = document.createElement('div');
            noteEl.className = 'fl-sc-note';
            entryEl.appendChild(noteEl);
          }
          const safeNote = cfg.note.trim().slice(0, 50);
          if (noteEl.dataset.val !== safeNote) {
            noteEl.dataset.val = safeNote;
            noteEl.innerHTML = `<span class="fl-sc-note-icon">✎</span><span>${escapeHtml(safeNote)}</span>`;
          }
        } else if (noteEl) {
          noteEl.remove();
        }

        // 6. Touched class & action buttons (Eye, Customize, Reset curved arrow)
        entryEl.classList.toggle('fl-sc-touched', touched);
        renderActionButtons(entryEl, {
          mode: 'schedule',
          scheduleKey: route.scheduleKey,
          itemKey: cellKey,
          studyId,
          origName,
          cfg,
          touched
        });
      });
    });

    renderPageToolbar(grid.parentElement, grid, {
      mode: 'schedule',
      scheduleKey: route.scheduleKey,
      hiddenCount,
      touchedCount
    });
  }

  // =========================================================================
  // Apply Customization to Subjects Page (/app/learning/:id/studies)
  // =========================================================================
  function applySubjectsPage() {
    const route = getSubjectsRouteInfo();
    if (!route) return;

    const tables = document.querySelectorAll('.lm-index .lm-grid table.table');
    if (!tables.length) return;

    tables.forEach((table) => {
      const rows = table.querySelectorAll('tbody > tr');
      if (!rows.length) return;

      let hiddenCount = 0;
      let touchedCount = 0;
      let isSubjectsTable = false;

      rows.forEach((tr) => {
        const subjectLink = tr.querySelector('td.wrap > a[href*="/studies/"]');
        if (!subjectLink) return;
        isSubjectsTable = true;

        if (!subjectLink.dataset.flOrigName) {
          const candidate = (subjectLink.textContent || '').trim();
          if (!candidate) return;
          subjectLink.dataset.flOrigName = candidate;
        }
        const origName = subjectLink.dataset.flOrigName;
        const studyId = extractStudyIdFromHref(subjectLink.getAttribute('href') || subjectLink.getAttribute('ng-href'));
        const rowKey = studyId ? `study_${studyId}` : `study_name_${normName(origName)}`;

        tr.classList.add('fl-sc-subject-row');
        tr.dataset.flScRowKey = rowKey;
        tr.dataset.flStudyId = studyId;
        tr.dataset.flOrigName = origName;

        const cfg = getSubjectRowConfig(rowKey);
        const renamed = getRenamedSubject(studyId, origName);
        const touched = isCellTouched(cfg, studyId, origName);

        if (cfg.hidden) hiddenCount++;
        if (touched) touchedCount++;

        // 1. Apply synced subject rename
        const targetDisplay = renamed || origName;
        if (subjectLink.textContent !== targetDisplay) {
          subjectLink.textContent = targetDisplay;
        }
        subjectLink.title = renamed ? `${renamed} (оригинал: ${origName})` : origName;

        // 2. Hidden row
        tr.classList.toggle('fl-sc-row-hidden', Boolean(cfg.hidden));

        // 3. Inner border across row
        const borderPreset = getPresetById(cfg.border);
        if (borderPreset) {
          tr.classList.add('fl-sc-row-bordered');
          tr.style.setProperty('--fl-sc-border-color', borderPreset.hex);
        } else {
          tr.classList.remove('fl-sc-row-bordered');
          tr.style.removeProperty('--fl-sc-border-color');
        }

        // 4. Translucent fill across row
        const fillPreset = getPresetById(cfg.fill);
        if (fillPreset) {
          tr.classList.add('fl-sc-row-filled');
          tr.style.setProperty('--fl-sc-fill-color', fillPreset.fill);
        } else {
          tr.classList.remove('fl-sc-row-filled');
          tr.style.removeProperty('--fl-sc-fill-color');
        }

        // 5. Short note (up to 50 chars) inside the subject title cell
        const wrapCell = subjectLink.closest('td.wrap');
        if (wrapCell) {
          let noteEl = wrapCell.querySelector(':scope > .fl-sc-note');
          if (cfg.note && cfg.note.trim()) {
            if (!noteEl) {
              noteEl = document.createElement('div');
              noteEl.className = 'fl-sc-note';
              wrapCell.appendChild(noteEl);
            }
            const safeNote = cfg.note.trim().slice(0, 50);
            if (noteEl.dataset.val !== safeNote) {
              noteEl.dataset.val = safeNote;
              noteEl.innerHTML = `<span class="fl-sc-note-icon">✎</span><span>${escapeHtml(safeNote)}</span>`;
            }
          } else if (noteEl) {
            noteEl.remove();
          }
        }

        // 6. Action buttons inside last cell of the row
        tr.classList.toggle('fl-sc-touched', touched);
        const lastCell = tr.querySelector('td:last-child');
        if (lastCell) {
          renderRowActionButtons(lastCell, tr, {
            mode: 'subject',
            itemKey: rowKey,
            studyId,
            origName,
            cfg,
            touched
          });
        }
      });

      if (isSubjectsTable) {
        const indexWrap = table.closest('.lm-index');
        if (indexWrap && indexWrap.parentElement) {
          renderPageToolbar(indexWrap.parentElement, indexWrap, {
            mode: 'subject',
            hiddenCount,
            touchedCount
          });
        }
      }
    });
  }

  // =========================================================================
  // Buttons & Popover UI
  // =========================================================================
  function renderActionButtons(containerEl, ctx) {
    let wrap = containerEl.querySelector(':scope > .fl-sc-cell-actions');
    const sig = `${Boolean(ctx.cfg.hidden)}|${Boolean(ctx.touched)}`;
    if (wrap && wrap.dataset.sig === sig) {
      wrap._ctx = ctx;
      return;
    }

    if (!wrap) {
      wrap = document.createElement('div');
      wrap.className = 'fl-sc-cell-actions';
      containerEl.appendChild(wrap);
    }
    wrap.dataset.sig = sig;
    wrap._ctx = ctx;
    wrap.innerHTML = buildButtonsHtml(ctx);
    bindButtons(wrap, containerEl);
  }

  function renderRowActionButtons(lastCell, trEl, ctx) {
    let wrap = lastCell.querySelector(':scope > .fl-sc-row-actions-wrap');
    const sig = `${Boolean(ctx.cfg.hidden)}|${Boolean(ctx.touched)}`;
    if (wrap && wrap.dataset.sig === sig) {
      wrap._ctx = ctx;
      return;
    }

    if (!wrap) {
      wrap = document.createElement('span');
      wrap.className = 'fl-sc-row-actions-wrap';
      lastCell.appendChild(wrap);
    }
    wrap.dataset.sig = sig;
    wrap._ctx = ctx;
    wrap.innerHTML = buildButtonsHtml(ctx);
    bindButtons(wrap, trEl);
  }

  function buildButtonsHtml(ctx) {
    const isHidden = Boolean(ctx.cfg.hidden);
    return `
      <button type="button" class="fl-sc-btn fl-sc-btn-eye" title="${isHidden ? 'Показать' : 'Скрыть'}">${isHidden ? SVG_EYE : SVG_EYE_OFF}</button>
      <button type="button" class="fl-sc-btn fl-sc-btn-edit" title="Редактировать оформление, подпись и название">${SVG_PENCIL}</button>
      ${ctx.touched ? `<button type="button" class="fl-sc-btn fl-sc-btn-reset" title="Сбросить до изначального состояния">${SVG_UNDO}</button>` : ''}
    `;
  }

  function bindButtons(wrap, ownerEl) {
    const eyeBtn = wrap.querySelector('.fl-sc-btn-eye');
    const editBtn = wrap.querySelector('.fl-sc-btn-edit');
    const resetBtn = wrap.querySelector('.fl-sc-btn-reset');

    eyeBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const ctx = wrap._ctx;
      if (!ctx) return;
      if (ctx.mode === 'schedule') {
        updateCellConfig(ctx.scheduleKey, ctx.itemKey, { hidden: !ctx.cfg.hidden });
      } else {
        updateSubjectRowConfig(ctx.itemKey, { hidden: !ctx.cfg.hidden });
      }
      applyCurrentPage();
    });

    editBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const ctx = wrap._ctx;
      if (!ctx) return;
      openPopover(editBtn, ownerEl, ctx);
    });

    resetBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const ctx = wrap._ctx;
      if (!ctx) return;
      resetItem(ctx);
      closePopover();
      applyCurrentPage();
    });
  }

  function resetItem(ctx) {
    if (ctx.mode === 'schedule') {
      updateCellConfig(ctx.scheduleKey, ctx.itemKey, { hidden: false, border: null, fill: null, note: '' });
    } else {
      updateSubjectRowConfig(ctx.itemKey, { hidden: false, border: null, fill: null, note: '' });
    }
    if (getRenamedSubject(ctx.studyId, ctx.origName)) {
      setRenamedSubject(ctx.studyId, ctx.origName, '');
    }
  }

  function renderPageToolbar(parentEl, beforeEl, info) {
    if (!parentEl || !beforeEl) return;
    let bar = parentEl.querySelector(':scope > .fl-sc-toolbar');
    if (info.hiddenCount === 0 && info.touchedCount === 0) {
      if (bar) bar.remove();
      return;
    }

    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'fl-sc-toolbar';
      parentEl.insertBefore(bar, beforeEl);
    }

    const sig = `${info.mode}|${info.scheduleKey || ''}|${info.hiddenCount}|${info.touchedCount}|${state.hideCompletely}`;
    if (bar.dataset.sig === sig) return;
    bar.dataset.sig = sig;

    const label = info.mode === 'schedule' ? 'Кастомизация расписания:' : 'Кастомизация предметов:';
    bar.innerHTML = `
      <span><strong>${label}</strong> изменено ${info.touchedCount}${info.hiddenCount ? `, скрыто ${info.hiddenCount}` : ''}</span>
      ${info.hiddenCount > 0 ? `
        <button type="button" class="fl-sc-toolbar-btn ${state.hideCompletely ? 'active' : ''}" data-act="toggle-hide-mode">
          ${state.hideCompletely ? 'Показать места скрытых' : 'Убрать скрытые с экрана'}
        </button>
        <button type="button" class="fl-sc-toolbar-btn" data-act="unhide-all">Вернуть скрытые (${info.hiddenCount})</button>
      ` : ''}
      <button type="button" class="fl-sc-toolbar-btn danger" data-act="reset-all">Сбросить всё</button>
    `;

    bar.querySelector('[data-act="toggle-hide-mode"]')?.addEventListener('click', () => {
      state.hideCompletely = !state.hideCompletely;
      document.documentElement.classList.toggle(HIDE_COMPLETELY_CLASS, state.hideCompletely);
      applyCurrentPage();
    });

    bar.querySelector('[data-act="unhide-all"]')?.addEventListener('click', () => {
      if (info.mode === 'schedule' && state.data.schedules[info.scheduleKey]?.cells) {
        for (const key of Object.keys(state.data.schedules[info.scheduleKey].cells)) {
          delete state.data.schedules[info.scheduleKey].cells[key].hidden;
          if (Object.keys(state.data.schedules[info.scheduleKey].cells[key]).length === 0) {
            delete state.data.schedules[info.scheduleKey].cells[key];
          }
        }
      } else if (info.mode === 'subject') {
        for (const key of Object.keys(state.data.subjects)) {
          delete state.data.subjects[key].hidden;
          if (Object.keys(state.data.subjects[key]).length === 0) {
            delete state.data.subjects[key];
          }
        }
      }
      state.hideCompletely = false;
      document.documentElement.classList.remove(HIDE_COMPLETELY_CLASS);
      saveData();
      applyCurrentPage();
    });

    bar.querySelector('[data-act="reset-all"]')?.addEventListener('click', () => {
      if (info.mode === 'schedule') {
        if (state.data.schedules[info.scheduleKey]) {
          state.data.schedules[info.scheduleKey].cells = {};
        }
      } else {
        state.data.subjects = {};
      }
      state.hideCompletely = false;
      document.documentElement.classList.remove(HIDE_COMPLETELY_CLASS);
      saveData();
      applyCurrentPage();
    });
  }

  function closePopover() {
    const pop = document.getElementById('fl-sc-popover');
    if (pop) pop.remove();
    if (state.activePopoverTarget) {
      state.activePopoverTarget.classList.remove('fl-sc-popover-open');
      state.activePopoverTarget = null;
    }
  }

  function openPopover(anchorBtn, ownerEl, ctx) {
    closePopover();
    state.activePopoverTarget = ownerEl;
    ownerEl.classList.add('fl-sc-popover-open');

    const cfg = ctx.mode === 'schedule'
      ? getCellConfig(ctx.scheduleKey, ctx.itemKey)
      : getSubjectRowConfig(ctx.itemKey);
    const currentRename = getRenamedSubject(ctx.studyId, ctx.origName);
    const currentNote = (cfg.note || '').slice(0, 50);

    const pop = document.createElement('div');
    pop.id = 'fl-sc-popover';

    const borderSwatches = `
      <button type="button" class="fl-sc-swatch fl-sc-swatch-none ${!cfg.border ? 'active' : ''}" data-border="" title="Без обводки"></button>
      ${COLOR_PRESETS.map((c) => `
        <button type="button" class="fl-sc-swatch ${cfg.border === c.id ? 'active' : ''}" data-border="${c.id}" style="background:${c.hex}" title="${c.label}"></button>
      `).join('')}
    `;

    const fillSwatches = `
      <button type="button" class="fl-sc-swatch fl-sc-swatch-none ${!cfg.fill ? 'active' : ''}" data-fill="" title="Без заливки"></button>
      ${COLOR_PRESETS.map((c) => `
        <button type="button" class="fl-sc-swatch ${cfg.fill === c.id ? 'active' : ''}" data-fill="${c.id}" style="background:${c.hex}; opacity:0.65" title="${c.label}"></button>
      `).join('')}
    `;

    pop.innerHTML = `
      <div class="fl-sc-pop-header">
        <div class="fl-sc-pop-title" title="${escapeHtml(ctx.origName)}">${escapeHtml(currentRename || ctx.origName)}</div>
        <button type="button" class="fl-sc-pop-close" aria-label="Закрыть">&times;</button>
      </div>

      <div class="fl-sc-pop-body">
        <div class="fl-sc-pop-group">
          <div class="fl-sc-pop-label"><span>Внутренняя обводка</span></div>
          <div class="fl-sc-swatches">${borderSwatches}</div>
        </div>

        <div class="fl-sc-pop-group">
          <div class="fl-sc-pop-label"><span>Полупрозрачная заливка</span></div>
          <div class="fl-sc-swatches">${fillSwatches}</div>
        </div>

        <div class="fl-sc-pop-group">
          <div class="fl-sc-pop-label">
            <span>Короткая подпись</span>
            <span id="fl-sc-note-counter">${currentNote.length}/50</span>
          </div>
          <input type="text" class="form-control" id="fl-sc-note-input" maxlength="50" placeholder="Например: Сдать лабу №4..." value="${escapeHtml(currentNote)}">
        </div>

        <div class="fl-sc-pop-group">
          <div class="fl-sc-pop-label"><span>Название предмета</span></div>
          <input type="text" class="form-control" id="fl-sc-rename-input" maxlength="100" placeholder="${escapeHtml(ctx.origName)}" value="${escapeHtml(currentRename)}">
          <div class="fl-sc-hint">Применяется в расписании и списке предметов</div>
        </div>
      </div>

      <div class="fl-sc-pop-footer">
        <button type="button" class="btn btn-default btn-sm" id="fl-sc-pop-reset">${SVG_UNDO}<span>Сбросить</span></button>
        <button type="button" class="btn btn-primary btn-sm" id="fl-sc-pop-save">Готово</button>
      </div>
    `;

    document.body.appendChild(pop);

    // Smart viewport positioning
    const rect = anchorBtn.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    let top = rect.bottom + 6;
    let left = rect.right - popRect.width;

    if (left < 12) left = 12;
    if (left + popRect.width > window.innerWidth - 12) {
      left = window.innerWidth - popRect.width - 12;
    }
    if (top + popRect.height > window.innerHeight - 12) {
      top = Math.max(12, rect.top - popRect.height - 6);
    }

    pop.style.top = `${Math.round(top)}px`;
    pop.style.left = `${Math.round(left)}px`;

    // Wire events
    pop.querySelector('.fl-sc-pop-close')?.addEventListener('click', closePopover);

    pop.querySelectorAll('[data-border]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-border') || null;
        pop.querySelectorAll('[data-border]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        if (ctx.mode === 'schedule') {
          updateCellConfig(ctx.scheduleKey, ctx.itemKey, { border: val });
        } else {
          updateSubjectRowConfig(ctx.itemKey, { border: val });
        }
        applyCurrentPage();
      });
    });

    pop.querySelectorAll('[data-fill]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-fill') || null;
        pop.querySelectorAll('[data-fill]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        if (ctx.mode === 'schedule') {
          updateCellConfig(ctx.scheduleKey, ctx.itemKey, { fill: val });
        } else {
          updateSubjectRowConfig(ctx.itemKey, { fill: val });
        }
        applyCurrentPage();
      });
    });

    const noteInput = pop.querySelector('#fl-sc-note-input');
    const noteCounter = pop.querySelector('#fl-sc-note-counter');
    const renameInput = pop.querySelector('#fl-sc-rename-input');

    noteInput?.addEventListener('input', () => {
      const val = noteInput.value.slice(0, 50);
      if (noteCounter) noteCounter.textContent = `${val.length}/50`;
      if (ctx.mode === 'schedule') {
        updateCellConfig(ctx.scheduleKey, ctx.itemKey, { note: val });
      } else {
        updateSubjectRowConfig(ctx.itemKey, { note: val });
      }
      applyCurrentPage();
    });

    renameInput?.addEventListener('input', () => {
      const val = renameInput.value;
      setRenamedSubject(ctx.studyId, ctx.origName, val);
      const titleEl = pop.querySelector('.fl-sc-pop-title');
      if (titleEl) titleEl.textContent = val.trim() || ctx.origName;
      applyCurrentPage();
    });

    pop.querySelector('#fl-sc-pop-reset')?.addEventListener('click', () => {
      resetItem(ctx);
      closePopover();
      applyCurrentPage();
    });

    pop.querySelector('#fl-sc-pop-save')?.addEventListener('click', () => {
      closePopover();
    });
  }

  // =========================================================================
  // Cleanup when Feature Toggle is Turned OFF
  // =========================================================================
  function cleanupAllDOM() {
    closePopover();
    document.documentElement.classList.remove(HTML_CLASS, HIDE_COMPLETELY_CLASS);

    document.querySelectorAll('.fl-sc-cell-actions, .fl-sc-row-actions-wrap, .fl-sc-note, .fl-sc-toolbar').forEach((el) => el.remove());

    document.querySelectorAll('.schedule-entry').forEach((entryEl) => {
      entryEl.classList.remove('fl-sc-hidden', 'fl-sc-bordered', 'fl-sc-filled', 'fl-sc-touched', 'fl-sc-popover-open');
      entryEl.style.removeProperty('--fl-sc-border-color');
      entryEl.style.removeProperty('--fl-sc-fill-color');
    });

    document.querySelectorAll('table.table > tbody > tr').forEach((tr) => {
      tr.classList.remove('fl-sc-subject-row', 'fl-sc-row-hidden', 'fl-sc-row-bordered', 'fl-sc-row-filled', 'fl-sc-touched', 'fl-sc-popover-open');
      tr.style.removeProperty('--fl-sc-border-color');
      tr.style.removeProperty('--fl-sc-fill-color');
    });

    document.querySelectorAll('[data-fl-orig-name]').forEach((el) => {
      if (el.tagName === 'A' || el.tagName === 'SPAN') {
        el.textContent = el.dataset.flOrigName;
        el.title = el.dataset.flOrigName;
      }
    });
  }

  function applyCurrentPage() {
    if (!state.enabled) return;
    if (getScheduleRouteInfo()) {
      applySchedulePage();
    } else if (getSubjectsRouteInfo()) {
      applySubjectsPage();
    }
  }

  function scheduleApply() {
    if (!state.enabled) return;
    if (state.renderTimer) clearTimeout(state.renderTimer);
    state.renderTimer = setTimeout(() => {
      state.renderTimer = null;
      applyCurrentPage();
    }, 65);
  }

  function setEnabled(enable, saveLocal = true) {
    state.enabled = Boolean(enable);
    if (saveLocal) {
      try {
        localStorage.setItem(STORAGE_ENABLED_KEY, state.enabled ? 'true' : 'false');
      } catch (e) {}
    }

    if (state.enabled) {
      document.documentElement.classList.add(HTML_CLASS);
      scheduleApply();
    } else {
      cleanupAllDOM();
    }
    window.dispatchEvent(new CustomEvent('forlabs-renames-updated'));
  }

  function init() {
    // Fast synchronous state read
    try {
      const cached = localStorage.getItem(STORAGE_ENABLED_KEY);
      state.enabled = cached !== 'false';
    } catch (e) {
      state.enabled = true;
    }

    if (state.enabled) {
      document.documentElement.classList.add(HTML_CLASS);
    }

    loadData().then(() => {
      if (state.enabled) scheduleApply();
    });

    // Click outside popover & ESC to close
    document.addEventListener('click', (e) => {
      const pop = document.getElementById('fl-sc-popover');
      if (pop && !pop.contains(e.target) && !e.target.closest('.fl-sc-btn-edit')) {
        closePopover();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closePopover();
    });

    // Listen to storage changes (from popup or other tabs)
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;
        if ('scheduleCustomization' in changes) {
          setEnabled(Boolean(changes.scheduleCustomization.newValue), true);
        }
        if (STORAGE_DATA_KEY in changes && changes[STORAGE_DATA_KEY].newValue) {
          const d = changes[STORAGE_DATA_KEY].newValue;
          state.data = {
            schedules: d.schedules || {},
            subjects: d.subjects || {},
            renamesById: d.renamesById || {},
            renamesByName: d.renamesByName || {}
          };
          scheduleApply();
        }
      });
    }

    const startObserver = () => {
      if (state.observer) return;
      state.observer = new MutationObserver((mutations) => {
        if (!state.enabled) return;
        if (location.pathname !== state.lastPath) {
          state.lastPath = location.pathname;
          closePopover();
        }
        if (!getScheduleRouteInfo() && !getSubjectsRouteInfo()) return;
        // Ignore mutations triggered inside our own customization UI controls
        const hasExternalMutation = mutations.some((m) => {
          const el = m.target && m.target.nodeType === 1 ? m.target : m.target?.parentElement;
          return !(el && el.closest('.fl-sc-toolbar, #fl-sc-popover, .fl-sc-cell-actions, .fl-sc-row-actions-wrap, .fl-sc-note'));
        });
        if (hasExternalMutation) {
          scheduleApply();
        }
      });

      state.observer.observe(document.body || document.documentElement, {
        childList: true,
        subtree: true
      });

      scheduleApply();
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startObserver, { once: true });
    } else {
      startObserver();
    }
  }

  init();
})();
