/**
 * Forlabs Helper — Test Question Screenshot Engine ("Ускорение самопроверки на тестах")
 * Captures the FULL height of any open test/exam question (Course Program, Exams, Forlabs Tests)
 * as a clean standalone PNG — automatically expanding <select> answer dropdown lists.
 */

(function () {
  'use strict';

  const STORAGE_KEY = 'forlabs_test_screenshot';
  const CHROME_KEY = 'testScreenshot';
  const ENABLED_CLASS = 'forlabs-test-screenshot-enabled';

  const STYLE_PROPS = [
    'display', 'position', 'top', 'right', 'bottom', 'left',
    'box-sizing', 'width', 'min-width', 'max-width', 'height', 'min-height',
    'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'border-top-width', 'border-top-style', 'border-top-color',
    'border-right-width', 'border-right-style', 'border-right-color',
    'border-bottom-width', 'border-bottom-style', 'border-bottom-color',
    'border-left-width', 'border-left-style', 'border-left-color',
    'border-top-left-radius', 'border-top-right-radius',
    'border-bottom-right-radius', 'border-bottom-left-radius',
    'background-color', 'background-image', 'background-repeat', 'background-position', 'background-size',
    'color', 'opacity', 'visibility',
    'font-family', 'font-size', 'font-weight', 'font-style', 'font-variant',
    'line-height', 'letter-spacing', 'text-align', 'text-decoration', 'text-transform',
    'white-space', 'word-break', 'overflow-wrap', 'word-spacing', 'vertical-align',
    'flex-direction', 'flex-wrap', 'flex-grow', 'flex-shrink', 'flex-basis',
    'align-items', 'align-self', 'justify-content', 'gap', 'row-gap', 'column-gap',
    'grid-template-columns', 'grid-template-rows', 'grid-gap',
    'float', 'clear', 'list-style-type', 'list-style-position',
    'table-layout', 'border-collapse', 'border-spacing',
    'box-shadow', 'object-fit', 'fill', 'stroke', 'stroke-width'
  ];

  const FA_REPLACEMENTS = {
    'fa-arrows-v': '↕',
    'fa-arrows-h': '↔',
    'fa-arrows': '✥',
    'fa-play': '▶',
    'fa-check': '✓',
    'fa-check-circle': '✓',
    'fa-times': '✕',
    'fa-times-circle': '✕',
    'fa-info-circle': 'ⓘ',
    'fa-exclamation-triangle': '⚠',
    'fa-exclamation-circle': '!',
    'fa-code': '</>',
    'fa-file': '📄',
    'fa-spinner': '⏳',
    'fa-chevron-down': '▾',
    'fa-chevron-up': '▴',
    'fa-caret-down': '▾',
    'fa-caret-up': '▴'
  };

  const CAMERA_SVG = `
    <svg class="fl-ts-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>
      <circle cx="12" cy="13" r="4"/>
    </svg>
  `.trim();

  const CHECK_SVG = `
    <svg class="fl-ts-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <polyline points="20 6 9 17 4 12"/>
    </svg>
  `.trim();

  const TestScreenshotModule = {
    isEnabled: true,
    observer: null,
    rafId: null,
    isCapturing: false,
    toastTimer: null,
    lastBlobUrl: null,

    init() {
      try {
        const cached = localStorage.getItem(STORAGE_KEY);
        this.isEnabled = cached !== 'false';
      } catch (e) {
        this.isEnabled = true;
      }

      this.applyEnabledClass();
      this.syncWithChromeStorage();
      this.startObserver();
      this.bindShortcut();
    },

    applyEnabledClass() {
      document.documentElement.classList.toggle(ENABLED_CLASS, this.isEnabled);
      if (!this.isEnabled) {
        this.removeAllButtons();
      } else {
        this.scheduleScan();
      }
    },

    syncWithChromeStorage() {
      if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;

      chrome.storage.local.get({ [CHROME_KEY]: true }, (res) => {
        const enabled = Boolean(res[CHROME_KEY]);
        this.isEnabled = enabled;
        try {
          localStorage.setItem(STORAGE_KEY, enabled ? 'true' : 'false');
        } catch (e) {}
        this.applyEnabledClass();
      });

      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local' || !(CHROME_KEY in changes)) return;
        const enabled = Boolean(changes[CHROME_KEY].newValue);
        this.isEnabled = enabled;
        try {
          localStorage.setItem(STORAGE_KEY, enabled ? 'true' : 'false');
        } catch (e) {}
        this.applyEnabledClass();
      });
    },

    startObserver() {
      const attach = () => {
        if (this.observer) return;
        this.scan();
        this.observer = new MutationObserver(() => {
          if (this.isEnabled) this.scheduleScan();
        });
        this.observer.observe(document.body || document.documentElement, {
          childList: true,
          subtree: true
        });
      };

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', attach, { once: true });
      } else {
        attach();
      }
    },

    bindShortcut() {
      document.addEventListener('keydown', (e) => {
        if (!this.isEnabled || this.isCapturing) return;
        if (!e.altKey || e.ctrlKey || e.metaKey) return;
        if (e.code !== 'KeyS') return;

        const target = this.findActiveQuestionElement();
        if (!target) return;

        e.preventDefault();
        e.stopPropagation();
        const btn = this.findButtonForQuestion(target);
        this.captureQuestion(target, btn, { forceDownload: e.shiftKey });
      });
    },

    scheduleScan() {
      if (this.rafId) return;
      this.rafId = requestAnimationFrame(() => {
        this.rafId = null;
        if (this.isEnabled) this.scan();
      });
    },

    isVisible(el) {
      if (!el || !el.isConnected) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 20 && rect.height > 20;
    },

    findAllQuestionElements() {
      const items = Array.from(document.querySelectorAll('.passing-item'));
      // Also support standalone Forlabs test views using .test-items-details .test-item
      const standaloneItems = Array.from(document.querySelectorAll('.test-items-details .test-item'));
      return [...items, ...standaloneItems].filter((el) => {
        if (el.closest('[data-fl-ts-offscreen="true"]')) return false;
        return this.isVisible(el);
      });
    },

    findActiveQuestionElement() {
      const visible = this.findAllQuestionElements();
      if (!visible.length) return null;
      // Prefer question inside topmost dialog
      const inDialog = visible.filter((el) => el.closest('.lm-dialog-content'));
      return inDialog.length ? inDialog[inDialog.length - 1] : visible[0];
    },

    findButtonForQuestion(questionEl) {
      const dialog = questionEl.closest('.lm-dialog-content');
      if (dialog) {
        return dialog.querySelector('.fl-ts-capture-btn');
      }
      const prev = questionEl.previousElementSibling;
      if (prev && prev.classList.contains('fl-ts-inline-bar')) {
        return prev.querySelector('.fl-ts-capture-btn');
      }
      return null;
    },

    removeAllButtons() {
      document.querySelectorAll('.fl-ts-capture-btn, .fl-ts-inline-bar').forEach((el) => el.remove());
    },

    scan() {
      if (!this.isEnabled) {
        this.removeAllButtons();
        return;
      }

      const activeQuestions = this.findAllQuestionElements();
      const activeDialogs = new Set();

      activeQuestions.forEach((questionEl) => {
        const dialog = questionEl.closest('.lm-dialog-content');
        if (dialog) {
          activeDialogs.add(dialog);
          const footer = dialog.querySelector('.lm-dialog-footer');
          if (footer) {
            if (!footer.querySelector('.fl-ts-capture-btn')) {
              const btn = this.createCaptureButton(() => {
                return dialog.querySelector('.passing-item') || questionEl;
              });
              footer.appendChild(btn);
            }
            return;
          }
        }

        // Fallback for standalone test pages or dialogs without footer
        const prev = questionEl.previousElementSibling;
        if (!prev || !prev.classList.contains('fl-ts-inline-bar')) {
          const bar = document.createElement('div');
          bar.className = 'fl-ts-inline-bar';
          bar.setAttribute('data-fl-ts-ui', 'true');
          const btn = this.createCaptureButton(() => questionEl);
          bar.appendChild(btn);
          questionEl.parentNode.insertBefore(bar, questionEl);
        }
      });

      // Clean up stale dialog footer buttons when dialog leaves question state (e.g. results screen)
      document.querySelectorAll('.lm-dialog-content').forEach((dialog) => {
        if (!activeDialogs.has(dialog)) {
          dialog.querySelectorAll('.lm-dialog-footer .fl-ts-capture-btn').forEach((b) => b.remove());
        }
      });

      // Clean up orphaned inline bars
      document.querySelectorAll('.fl-ts-inline-bar').forEach((bar) => {
        const next = bar.nextElementSibling;
        if (!next || (!next.classList.contains('passing-item') && !next.classList.contains('test-item'))) {
          bar.remove();
        }
      });
    },

    createCaptureButton(getTargetFn) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-default fl-ts-capture-btn';
      btn.setAttribute('data-fl-ts-ui', 'true');
      btn.title = 'Сделать полный скриншот вопроса с открытыми списками (Alt+S; Shift+клик — скачать PNG)';
      btn.innerHTML = `${CAMERA_SVG}<span class="fl-ts-btn-label">Скриншот вопроса</span>`;

      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const target = getTargetFn();
        if (target) {
          this.captureQuestion(target, btn, { forceDownload: e.shiftKey });
        }
      });

      return btn;
    },

    // =========================================================================
    // Theme Token Detection (matches Light, Dark, Obsidian, Vkusno, Custom)
    // =========================================================================
    detectThemePalette(questionEl) {
      const html = document.documentElement;
      const rootStyle = window.getComputedStyle(html);
      const dialog = questionEl.closest('.lm-dialog-content') || questionEl.parentElement || document.body;
      const dialogStyle = window.getComputedStyle(dialog);
      const qStyle = window.getComputedStyle(questionEl.querySelector('.passing-item__question') || questionEl);

      const isObsidian = html.classList.contains('forlabs-theme-obsidian');
      const isCyberpunk = html.classList.contains('forlabs-theme-cyberpunk');
      const isDark = html.classList.contains('forlabs-dark-theme') || isObsidian || isCyberpunk;

      const accent = (rootStyle.getPropertyValue('--fl-theme-accent') || '').trim() ||
        (isCyberpunk ? '#fcee0a' : (isObsidian ? '#f7971d' : '#0f8dad'));
      const rawDialogBg = dialogStyle.backgroundColor;
      const cardBg = (rawDialogBg && rawDialogBg !== 'rgba(0, 0, 0, 0)' && rawDialogBg !== 'transparent')
        ? rawDialogBg
        : (isCyberpunk ? '#100c14' : (isObsidian ? '#151515' : (isDark ? '#1c1f24' : '#ffffff')));

      return {
        isDark,
        isObsidian,
        isCyberpunk,
        accent: isCyberpunk ? '#00f0ff' : accent,
        accentInk: (isObsidian || isCyberpunk) ? '#09090d' : '#ffffff',
        cardBg,
        surfaceBg: isCyberpunk ? '#16101c' : (isObsidian ? '#1e1e1e' : (isDark ? '#232830' : '#ffffff')),
        subtleBg: isCyberpunk ? '#1d1324' : (isObsidian ? '#252525' : (isDark ? '#29303b' : '#f4f6f8')),
        selectedBg: isCyberpunk ? 'rgba(0, 240, 255, 0.16)' : (isObsidian ? 'rgba(247, 151, 29, 0.18)' : (isDark ? 'rgba(15, 141, 173, 0.22)' : 'rgba(12, 112, 135, 0.12)')),
        border: isCyberpunk ? 'rgba(255, 60, 65, 0.5)' : (isObsidian ? '#3a3a3a' : (isDark ? '#3a4250' : '#cfd6de')),
        divider: isCyberpunk ? 'rgba(255, 60, 65, 0.25)' : (isObsidian ? '#2b2b2b' : (isDark ? '#2f3642' : '#e6ebf0')),
        text: qStyle.color || (isDark ? '#e8ecf2' : '#222222'),
        muted: isCyberpunk ? '#9c8c9c' : (isObsidian ? '#9c9c9c' : (isDark ? '#9aa4b2' : '#6c757d')),
        fontFamily: qStyle.fontFamily || 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif'
      };
    },

    findQuestionHeading(questionEl) {
      const checkCandidate = (el) => {
        if (!el || el.nodeType !== 1) return null;
        if (el.getAttribute('data-fl-ts-ui') === 'true') return null;
        const txt = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
        if (/Вопрос\s*№\s*\d+/i.test(txt) && txt.length < 80) {
          return txt;
        }
        return null;
      };

      let cur = questionEl.previousElementSibling;
      while (cur) {
        const hit = checkCandidate(cur);
        if (hit) return hit;
        cur = cur.previousElementSibling;
      }

      if (questionEl.parentElement) {
        cur = questionEl.parentElement.previousElementSibling;
        while (cur) {
          const hit = checkCandidate(cur);
          if (hit) return hit;
          cur = cur.previousElementSibling;
        }
      }
      return null;
    },

    // =========================================================================
    // Image Inlining (same-origin fetch -> base64 data URI, canvas fallback)
    // =========================================================================
    async fetchAsDataUrl(src, liveImg) {
      if (!src) return null;
      if (src.startsWith('data:')) return src;

      try {
        const resp = await fetch(src, { credentials: 'include' });
        if (resp.ok) {
          const blob = await resp.blob();
          return await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
        }
      } catch (e) {}

      // Fallback: draw already-loaded live <img> to canvas if same-origin / CORS allows
      try {
        if (liveImg && liveImg.complete && liveImg.naturalWidth > 0) {
          const c = document.createElement('canvas');
          c.width = liveImg.naturalWidth;
          c.height = liveImg.naturalHeight;
          const ctx = c.getContext('2d');
          ctx.drawImage(liveImg, 0, 0);
          return c.toDataURL('image/png');
        }
      } catch (e) {}

      return null;
    },

    sanitizeBackgroundImage(bgImg) {
      if (!bgImg || bgImg === 'none') return 'none';
      // Allow gradients and inline data: URIs; strip any external/relative url(...) to prevent canvas taint
      if (/url\(/i.test(bgImg) && !/url\(\s*['"]?data:/i.test(bgImg)) {
        return 'none';
      }
      return bgImg;
    },

    copyComputedStyles(liveEl, cloneEl) {
      const cs = window.getComputedStyle(liveEl);
      const tag = liveEl.tagName.toUpperCase();
      const preserveBoxSize = tag === 'IMG' || tag === 'SVG' || tag === 'HR';

      for (const prop of STYLE_PROPS) {
        if ((prop === 'width' || prop === 'height' || prop === 'min-width' || prop === 'max-width') && !preserveBoxSize) {
          continue;
        }
        if (prop === 'min-height' && tag !== 'DIV') {
          continue;
        }
        if (prop === 'min-height' && !liveEl.classList.contains('passing-item__question')) {
          continue;
        }
        if (prop === 'position' || prop === 'top' || prop === 'right' || prop === 'bottom' || prop === 'left') {
          continue;
        }

        let val = cs.getPropertyValue(prop);
        if (!val) continue;
        if (prop === 'background-image') {
          val = this.sanitizeBackgroundImage(val);
        }
        cloneEl.style.setProperty(prop, val);
      }

      if (tag === 'TABLE') {
        cloneEl.style.width = '100%';
      }
      cloneEl.style.setProperty('max-height', 'none');
      cloneEl.style.setProperty('transition', 'none');
      cloneEl.style.setProperty('animation', 'none');
    },

    stripUnsafeAttributes(el) {
      const attrs = Array.from(el.attributes || []);
      for (const attr of attrs) {
        const name = attr.name.toLowerCase();
        if (
          name.startsWith('ng-') ||
          name.startsWith('data-ng-') ||
          name.startsWith('ui-') ||
          name.startsWith('on') ||
          name === 'tabindex' ||
          name === 'contenteditable' ||
          name === 'spellcheck'
        ) {
          el.removeAttribute(attr.name);
        }
      }
    },

    // =========================================================================
    // Control Materializers (Radio, Checkbox, Input, Textarea, Select Dropdown)
    // =========================================================================
    buildRadioOrCheckboxVisual(type, checked, palette) {
      const wrap = document.createElement('span');
      wrap.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;min-width:16px;margin-top:2px;flex-shrink:0;';

      if (type === 'radio') {
        const ringColor = checked ? palette.accent : palette.border;
        const innerDot = checked
          ? `<circle cx="8" cy="8" r="4" fill="${palette.accent}"/>`
          : '';
        wrap.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.75" fill="${palette.surfaceBg}" stroke="${ringColor}" stroke-width="1.5"/>${innerDot}</svg>`;
      } else {
        const boxFill = checked ? palette.accent : palette.surfaceBg;
        const boxStroke = checked ? palette.accent : palette.border;
        const checkMark = checked
          ? `<polyline points="4 8.3 6.8 11 12.2 5.2" fill="none" stroke="${palette.accentInk}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
          : '';
        wrap.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><rect x="1.25" y="1.25" width="13.5" height="13.5" rx="3" fill="${boxFill}" stroke="${boxStroke}" stroke-width="1.5"/>${checkMark}</svg>`;
      }
      return wrap;
    },

    buildTextFieldVisual(liveField, palette) {
      const cs = window.getComputedStyle(liveField);
      const val = (liveField.value || '').trim();
      const placeholder = liveField.getAttribute('placeholder') || '';
      const isTextarea = liveField.tagName === 'TEXTAREA';

      const box = document.createElement('div');
      box.style.boxSizing = 'border-box';
      box.style.width = '100%';
      box.style.minHeight = isTextarea ? '56px' : '36px';
      box.style.padding = cs.padding || '7px 12px';
      box.style.backgroundColor = cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? cs.backgroundColor : palette.surfaceBg;
      box.style.border = `1px solid ${cs.borderColor || palette.border}`;
      box.style.borderRadius = cs.borderRadius || '4px';
      box.style.fontFamily = cs.fontFamily || palette.fontFamily;
      box.style.fontSize = cs.fontSize || '14px';
      box.style.lineHeight = '1.45';
      box.style.whiteSpace = isTextarea ? 'pre-wrap' : 'normal';
      box.style.wordBreak = 'break-word';
      box.style.color = val ? (cs.color || palette.text) : palette.muted;
      box.textContent = val || placeholder || ' ';
      return box;
    },

    extractSelectOptions(liveSelect) {
      const options = [];
      for (const opt of Array.from(liveSelect.options || [])) {
        const text = (opt.textContent || '').replace(/\s+/g, ' ').trim();
        const isPlaceholder = !text || /^[\u2014\u2013\-]+$/.test(text) || opt.value === '?' || opt.value === 'undefined:undefined';
        options.push({
          text: text || '—',
          selected: opt.selected,
          disabled: opt.disabled,
          isPlaceholder
        });
      }
      return options;
    },

    buildExpandedSelectVisual(liveSelect, shouldExpand, sharedCount, palette) {
      const cs = window.getComputedStyle(liveSelect);
      const options = this.extractSelectOptions(liveSelect);
      const selectedOpt = options.find((o) => o.selected) || options[0] || { text: '—', isPlaceholder: true };
      const meaningfulOptions = options.filter((o) => !o.isPlaceholder);
      const listToShow = meaningfulOptions.length > 0 ? meaningfulOptions : options;
      const expand = shouldExpand && listToShow.length > 0;

      const wrap = document.createElement('div');
      wrap.style.boxSizing = 'border-box';
      wrap.style.width = '100%';
      wrap.style.display = 'flex';
      wrap.style.flexDirection = 'column';

      const baseRadius = cs.borderRadius && cs.borderRadius !== '0px' ? cs.borderRadius : '4px';

      // Select trigger box
      const trigger = document.createElement('div');
      trigger.style.boxSizing = 'border-box';
      trigger.style.width = '100%';
      trigger.style.display = 'flex';
      trigger.style.alignItems = 'center';
      trigger.style.justifyContent = 'space-between';
      trigger.style.gap = '8px';
      trigger.style.minHeight = '36px';
      trigger.style.padding = '7px 10px 7px 12px';
      trigger.style.backgroundColor = palette.surfaceBg;
      trigger.style.border = expand ? `1.5px solid ${palette.accent}` : `1px solid ${palette.border}`;
      trigger.style.borderRadius = expand ? `${baseRadius} ${baseRadius} 0 0` : baseRadius;
      trigger.style.fontFamily = cs.fontFamily || palette.fontFamily;
      trigger.style.fontSize = cs.fontSize || '14px';
      trigger.style.lineHeight = '1.35';
      trigger.style.color = selectedOpt.isPlaceholder ? palette.muted : palette.text;

      const labelSpan = document.createElement('span');
      labelSpan.style.flex = '1 1 auto';
      labelSpan.style.minWidth = '0';
      labelSpan.style.whiteSpace = 'normal';
      labelSpan.style.wordBreak = 'break-word';
      labelSpan.textContent = selectedOpt.text;

      const caret = document.createElement('span');
      caret.style.cssText = 'display:inline-flex;align-items:center;flex-shrink:0;';
      caret.innerHTML = expand
        ? `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 12 12"><path d="M2.5 7.5L6 4l3.5 3.5" fill="none" stroke="${palette.accent}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`
        : `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 12 12"><path d="M2.5 4.5L6 8l3.5-3.5" fill="none" stroke="${palette.muted}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

      trigger.appendChild(labelSpan);
      trigger.appendChild(caret);
      wrap.appendChild(trigger);

      if (expand) {
        const menu = document.createElement('div');
        menu.style.boxSizing = 'border-box';
        menu.style.width = '100%';
        menu.style.backgroundColor = palette.surfaceBg;
        menu.style.borderLeft = `1.5px solid ${palette.accent}`;
        menu.style.borderRight = `1.5px solid ${palette.accent}`;
        menu.style.borderBottom = `1.5px solid ${palette.accent}`;
        menu.style.borderTop = 'none';
        menu.style.borderRadius = `0 0 ${baseRadius} ${baseRadius}`;
        menu.style.boxShadow = palette.isDark
          ? '0 6px 16px rgba(0, 0, 0, 0.45)'
          : '0 6px 16px rgba(0, 0, 0, 0.12)';
        menu.style.overflow = 'hidden';

        if (sharedCount > 1) {
          const caption = document.createElement('div');
          caption.style.padding = '5px 11px';
          caption.style.fontSize = '11px';
          caption.style.fontWeight = '600';
          caption.style.letterSpacing = '0.01em';
          caption.style.color = palette.muted;
          caption.style.backgroundColor = palette.subtleBg;
          caption.style.borderBottom = `1px solid ${palette.divider}`;
          caption.textContent = `Варианты списка (общие для всех ${sharedCount} полей):`;
          menu.appendChild(caption);
        }

        listToShow.forEach((opt, idx) => {
          const item = document.createElement('div');
          item.style.display = 'flex';
          item.style.alignItems = 'flex-start';
          item.style.justifyContent = 'space-between';
          item.style.gap = '8px';
          item.style.padding = '6px 11px';
          item.style.fontSize = cs.fontSize || '13.5px';
          item.style.lineHeight = '1.35';
          item.style.fontFamily = cs.fontFamily || palette.fontFamily;
          item.style.color = palette.text;
          item.style.whiteSpace = 'normal';
          item.style.wordBreak = 'break-word';
          if (idx < listToShow.length - 1) {
            item.style.borderBottom = `1px solid ${palette.divider}`;
          }
          if (opt.selected) {
            item.style.backgroundColor = palette.selectedBg;
            item.style.fontWeight = '600';
          }

          const optText = document.createElement('span');
          optText.style.flex = '1 1 auto';
          optText.style.minWidth = '0';
          optText.textContent = opt.text;
          item.appendChild(optText);

          if (opt.selected) {
            const tick = document.createElement('span');
            tick.style.cssText = `color:${palette.accent};font-weight:700;flex-shrink:0;`;
            tick.textContent = '✓';
            item.appendChild(tick);
          }

          menu.appendChild(item);
        });

        wrap.appendChild(menu);
      }

      return wrap;
    },

    // =========================================================================
    // Recursive Styled Clone Builder
    // =========================================================================
    async buildStyledCaptureCard(questionEl, captureWidth) {
      const palette = this.detectThemePalette(questionEl);
      const headingText = this.findQuestionHeading(questionEl);

      // Pre-scan answer <select> elements so identical option sets expand cleanly once
      // while distinct <select> elements each expand automatically.
      const answerSelects = Array.from(questionEl.querySelectorAll('select')).filter((sel) => {
        if (!this.isVisible(sel)) return false;
        // Skip CodeMirror language switcher in Type 8 code runner questions
        if (sel.closest('[ng-controller="CodeRunnerController"]') && sel.getAttribute('ng-model') === 'selectedLang') {
          return false;
        }
        return true;
      });

      const selectMeta = new Map();
      const sigCounts = new Map();
      answerSelects.forEach((sel) => {
        const opts = this.extractSelectOptions(sel);
        const meaningful = opts.filter((o) => !o.isPlaceholder);
        const sig = (meaningful.length ? meaningful : opts).map((o) => o.text).join('\x1F');
        sigCounts.set(sig, (sigCounts.get(sig) || 0) + 1);
        selectMeta.set(sel, { sig });
      });
      const expandedSigs = new Set();

      const imageTasks = [];

      const cloneSubtree = (liveNode) => {
        if (liveNode.nodeType === Node.TEXT_NODE) {
          // Strip XML-illegal control characters
          const cleanText = (liveNode.nodeValue || '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
          return document.createTextNode(cleanText);
        }

        if (liveNode.nodeType !== Node.ELEMENT_NODE) {
          return null;
        }

        const tag = liveNode.tagName.toUpperCase();
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'IFRAME') {
          return null;
        }
        if (liveNode.getAttribute('data-fl-ts-ui') === 'true') {
          return null;
        }

        const liveStyle = window.getComputedStyle(liveNode);
        if (liveStyle.display === 'none' || liveStyle.visibility === 'hidden') {
          return null;
        }

        // Materialize inputs
        if (tag === 'INPUT') {
          const inputType = (liveNode.getAttribute('type') || 'text').toLowerCase();
          if (inputType === 'hidden') return null;
          if (inputType === 'radio' || inputType === 'checkbox') {
            return this.buildRadioOrCheckboxVisual(inputType, liveNode.checked, palette);
          }
          return this.buildTextFieldVisual(liveNode, palette);
        }

        if (tag === 'TEXTAREA') {
          return this.buildTextFieldVisual(liveNode, palette);
        }

        if (tag === 'SELECT') {
          const meta = selectMeta.get(liveNode);
          if (meta) {
            const shouldExpand = !expandedSigs.has(meta.sig);
            if (shouldExpand) expandedSigs.add(meta.sig);
            return this.buildExpandedSelectVisual(liveNode, shouldExpand, sigCounts.get(meta.sig) || 1, palette);
          }
          return this.buildExpandedSelectVisual(liveNode, false, 1, palette);
        }

        if (tag === 'CANVAS') {
          try {
            const img = document.createElement('img');
            img.src = liveNode.toDataURL('image/png');
            this.copyComputedStyles(liveNode, img);
            img.style.maxWidth = '100%';
            return img;
          } catch (e) {
            return null;
          }
        }

        // Replace Font Awesome icons with crisp Unicode glyphs so external icon fonts never break
        if (liveNode.classList && liveNode.classList.contains('fa')) {
          const glyphEl = document.createElement('span');
          let symbol = '';
          for (const cls of Array.from(liveNode.classList)) {
            if (FA_REPLACEMENTS[cls]) {
              symbol = FA_REPLACEMENTS[cls];
              break;
            }
          }
          glyphEl.style.display = 'inline-block';
          glyphEl.style.color = liveStyle.color || palette.text;
          glyphEl.style.fontSize = liveStyle.fontSize || '14px';
          glyphEl.style.marginRight = '4px';
          glyphEl.textContent = symbol;
          return glyphEl;
        }

        // Keep inline SVGs verbatim (math formulas, diagrams, etc.)
        if (liveNode instanceof SVGElement) {
          const svgClone = liveNode.cloneNode(true);
          svgClone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
          const rect = liveNode.getBoundingClientRect();
          if (!svgClone.getAttribute('width') && rect.width > 0) svgClone.setAttribute('width', String(Math.round(rect.width)));
          if (!svgClone.getAttribute('height') && rect.height > 0) svgClone.setAttribute('height', String(Math.round(rect.height)));
          svgClone.style.color = liveStyle.color;
          svgClone.style.fill = liveStyle.fill;
          return svgClone;
        }

        // Standard HTML element
        const cloneEl = document.createElement(liveNode.tagName.toLowerCase());
        // Preserve safe attributes needed for rendering
        for (const attr of Array.from(liveNode.attributes)) {
          const n = attr.name.toLowerCase();
          if (['src', 'alt', 'colspan', 'rowspan', 'width', 'height', 'class'].includes(n)) {
            cloneEl.setAttribute(attr.name, attr.value);
          }
        }
        this.stripUnsafeAttributes(cloneEl);
        this.copyComputedStyles(liveNode, cloneEl);

        // Inline <img> sources asynchronously
        if (tag === 'IMG') {
          const src = liveNode.currentSrc || liveNode.src || liveNode.getAttribute('src');
          cloneEl.style.maxWidth = '100%';
          cloneEl.style.height = 'auto';
          cloneEl.style.display = liveStyle.display === 'inline' ? 'inline-block' : liveStyle.display;
          imageTasks.push(
            this.fetchAsDataUrl(src, liveNode).then((dataUrl) => {
              if (dataUrl) {
                cloneEl.setAttribute('src', dataUrl);
              } else {
                cloneEl.removeAttribute('src');
              }
            })
          );
          return cloneEl;
        }

        // Layout normalization for Bootstrap rows, radio/checkbox labels, sortable & CodeMirror
        if (liveNode.classList.contains('passing-item')) {
          cloneEl.style.margin = '0';
          cloneEl.style.width = '100%';
          cloneEl.style.maxHeight = 'none';
          cloneEl.style.overflow = 'visible';
        }

        if (liveNode.classList.contains('row') && liveNode.querySelector(':scope > [class*="col-"]')) {
          cloneEl.style.display = 'flex';
          cloneEl.style.flexWrap = 'nowrap';
          cloneEl.style.alignItems = 'flex-start';
          cloneEl.style.gap = '14px';
          cloneEl.style.marginLeft = '0';
          cloneEl.style.marginRight = '0';
          cloneEl.style.width = '100%';
          if (liveNode.closest('.answer-item')) {
            cloneEl.style.padding = '8px 10px';
          }
        }

        if (liveNode.parentElement && liveNode.parentElement.classList.contains('row') && /\bcol-/.test(liveNode.className || '')) {
          cloneEl.style.float = 'none';
          cloneEl.style.flex = '1 1 0%';
          cloneEl.style.minWidth = '0';
          cloneEl.style.paddingLeft = '0';
          cloneEl.style.paddingRight = '0';
          cloneEl.style.width = 'auto';
        }

        if (tag === 'LABEL' && liveNode.closest('.radio, .checkbox')) {
          cloneEl.style.display = 'flex';
          cloneEl.style.alignItems = 'flex-start';
          cloneEl.style.gap = '10px';
          cloneEl.style.padding = '10px 12px';
          cloneEl.style.margin = '0';
          cloneEl.style.width = '100%';
        }

        if (liveNode.classList.contains('input-group') && liveNode.closest('.answer-item')) {
          cloneEl.style.display = 'flex';
          cloneEl.style.alignItems = 'center';
          cloneEl.style.gap = '10px';
          cloneEl.style.width = '100%';
        }

        if (liveNode.classList.contains('sort-handle')) {
          cloneEl.style.display = 'inline-flex';
          cloneEl.style.alignItems = 'center';
          cloneEl.style.whiteSpace = 'nowrap';
          cloneEl.style.width = 'auto';
          cloneEl.style.flexShrink = '0';
        }

        if (liveNode.classList.contains('answer-variant')) {
          cloneEl.style.flex = '1 1 auto';
          cloneEl.style.minWidth = '0';
          cloneEl.style.whiteSpace = liveNode.classList.contains('preline') ? 'pre-line' : 'normal';
          cloneEl.style.wordBreak = 'break-word';
        }

        if (tag === 'PRE' || tag === 'CODE') {
          cloneEl.style.whiteSpace = 'pre-wrap';
          cloneEl.style.wordBreak = 'break-word';
          cloneEl.style.overflowX = 'visible';
          cloneEl.style.maxHeight = 'none';
        }

        if (liveNode.classList.contains('CodeMirror') || liveNode.classList.contains('CodeMirror-scroll') || liveNode.classList.contains('CodeMirror-sizer')) {
          cloneEl.style.height = 'auto';
          cloneEl.style.maxHeight = 'none';
          cloneEl.style.overflow = 'visible';
        }

        // Recurse children
        for (const child of Array.from(liveNode.childNodes)) {
          const clonedChild = cloneSubtree(child);
          if (clonedChild) cloneEl.appendChild(clonedChild);
        }

        return cloneEl;
      };

      // Build clean outer screenshot card
      const card = document.createElement('div');
      card.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
      card.style.boxSizing = 'border-box';
      card.style.width = `${captureWidth}px`;
      card.style.padding = '18px 20px 20px 20px';
      card.style.backgroundColor = palette.cardBg;
      card.style.color = palette.text;
      card.style.fontFamily = palette.fontFamily;
      card.style.fontSize = '14px';
      card.style.lineHeight = '1.45';
      card.style.overflow = 'visible';

      if (headingText) {
        const header = document.createElement('div');
        header.style.textAlign = 'center';
        header.style.fontWeight = '700';
        header.style.fontSize = '15px';
        header.style.color = palette.text;
        header.style.marginBottom = '12px';
        header.textContent = headingText;
        card.appendChild(header);
      }

      const clonedQuestion = cloneSubtree(questionEl);
      if (clonedQuestion) {
        card.appendChild(clonedQuestion);
      }

      if (imageTasks.length) {
        await Promise.all(imageTasks);
      }

      return { card, headingText };
    },

    // =========================================================================
    // SVG foreignObject -> High-DPI Canvas -> Lossless PNG Blob
    // =========================================================================
    async renderCardToPngBlob(card, captureWidth) {
      const host = document.createElement('div');
      host.setAttribute('data-fl-ts-offscreen', 'true');
      host.setAttribute('data-fl-ts-ui', 'true');
      host.style.cssText = `
        position: fixed;
        left: -100000px;
        top: 0;
        width: ${captureWidth}px;
        height: auto;
        max-height: none;
        overflow: visible;
        z-index: -1;
        pointer-events: none;
      `;
      host.appendChild(card);
      document.body.appendChild(host);

      try {
        // Wait for layout & decoded inline images to settle
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

        const width = Math.max(captureWidth, Math.ceil(card.scrollWidth));
        const height = Math.max(60, Math.ceil(card.scrollHeight));

        const serializer = new XMLSerializer();
        const xhtml = serializer.serializeToString(card);
        const svgMarkup =
          `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
          `<foreignObject x="0" y="0" width="${width}" height="${height}">${xhtml}</foreignObject>` +
          `</svg>`;

        const svgDataUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgMarkup);

        const img = new Image();
        img.decoding = 'sync';

        await new Promise((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = (err) => reject(err || new Error('SVG render failed'));
          img.src = svgDataUrl;
        });

        // Respect Chromium max canvas limit (~16384px) while keeping crisp 2x Retina detail
        const maxDim = Math.max(width, height);
        const scale = maxDim * 2 <= 15500 ? 2 : Math.max(1, Math.floor(15500 / maxDim * 10) / 10);

        const canvas = document.createElement('canvas');
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);

        const ctx = canvas.getContext('2d');
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0, width, height);

        return await new Promise((resolve, reject) => {
          canvas.toBlob((blob) => {
            if (blob) resolve(blob);
            else reject(new Error('Canvas toBlob returned null'));
          }, 'image/png');
        });
      } finally {
        host.remove();
      }
    },

    buildFilename(headingText) {
      const m = headingText && headingText.match(/№\s*(\d+)/);
      const num = m ? `-${m[1]}` : '';
      const ts = new Date().toISOString().slice(11, 19).replace(/:/g, '-');
      return `forlabs-question${num}-${ts}.png`;
    },

    triggerDownload(blob, filename) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    },

    async copyBlobToClipboard(blob) {
      if (!navigator.clipboard || typeof navigator.clipboard.write !== 'function' || typeof ClipboardItem === 'undefined') {
        return false;
      }
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        return true;
      } catch (e) {
        return false;
      }
    },

    // =========================================================================
    // Capture Entry Point + Visual Feedback Toast & Lightbox
    // =========================================================================
    async captureQuestion(questionEl, btn, options = {}) {
      if (this.isCapturing || !questionEl) return;
      this.isCapturing = true;

      const labelEl = btn ? btn.querySelector('.fl-ts-btn-label') : null;
      const origHtml = btn ? btn.innerHTML : null;
      if (btn) {
        btn.disabled = true;
        btn.classList.add('is-capturing');
        if (labelEl) labelEl.textContent = 'Создаём…';
      }

      try {
        const rect = questionEl.getBoundingClientRect();
        const captureWidth = Math.max(560, Math.min(860, Math.round(rect.width) || 720));

        const { card, headingText } = await this.buildStyledCaptureCard(questionEl, captureWidth);
        const blob = await this.renderCardToPngBlob(card, captureWidth);
        const filename = this.buildFilename(headingText);

        let copied = false;
        if (options.forceDownload) {
          this.triggerDownload(blob, filename);
        } else {
          copied = await this.copyBlobToClipboard(blob);
          if (!copied) {
            this.triggerDownload(blob, filename);
          }
        }

        if (btn) {
          btn.classList.remove('is-capturing');
          btn.classList.add('is-success');
          btn.innerHTML = `${CHECK_SVG}<span class="fl-ts-btn-label">${copied ? 'Скопировано!' : 'Сохранено!'}</span>`;
          setTimeout(() => {
            if (btn && btn.isConnected && origHtml) {
              btn.classList.remove('is-success');
              btn.innerHTML = origHtml;
              btn.disabled = false;
            }
          }, 1800);
        }

        this.showToast(blob, filename, copied);
      } catch (err) {
        console.error('[Forlabs Helper] Test screenshot capture failed:', err);
        this.showErrorToast('Не удалось сделать скриншот вопроса');
        if (btn && origHtml) {
          btn.classList.remove('is-capturing');
          btn.innerHTML = origHtml;
          btn.disabled = false;
        }
      } finally {
        this.isCapturing = false;
      }
    },

    showToast(blob, filename, copied) {
      const existing = document.getElementById('fl-ts-toast');
      if (existing) existing.remove();
      if (this.toastTimer) clearTimeout(this.toastTimer);
      if (this.lastBlobUrl) {
        URL.revokeObjectURL(this.lastBlobUrl);
        this.lastBlobUrl = null;
      }

      const previewUrl = URL.createObjectURL(blob);
      this.lastBlobUrl = previewUrl;

      const toast = document.createElement('div');
      toast.id = 'fl-ts-toast';
      toast.className = 'fl-ts-toast';
      toast.setAttribute('data-fl-ts-ui', 'true');

      const thumb = document.createElement('img');
      thumb.className = 'fl-ts-toast-thumb';
      thumb.src = previewUrl;
      thumb.alt = 'Превью скриншота';
      thumb.title = 'Нажмите, чтобы открыть превью';
      thumb.addEventListener('click', () => this.openPreviewLightbox(previewUrl, blob, filename));

      const body = document.createElement('div');
      body.className = 'fl-ts-toast-body';

      const title = document.createElement('div');
      title.className = 'fl-ts-toast-title';
      title.textContent = copied ? 'Скриншот скопирован в буфер' : 'Скриншот сохранён (PNG)';

      const actions = document.createElement('div');
      actions.className = 'fl-ts-toast-actions';

      const dlBtn = document.createElement('button');
      dlBtn.type = 'button';
      dlBtn.className = 'fl-ts-toast-btn fl-ts-toast-btn-primary';
      dlBtn.textContent = 'Скачать PNG';
      dlBtn.addEventListener('click', () => this.triggerDownload(blob, filename));

      const viewBtn = document.createElement('button');
      viewBtn.type = 'button';
      viewBtn.className = 'fl-ts-toast-btn';
      viewBtn.textContent = 'Открыть';
      viewBtn.addEventListener('click', () => this.openPreviewLightbox(previewUrl, blob, filename));

      actions.appendChild(dlBtn);
      actions.appendChild(viewBtn);
      body.appendChild(title);
      body.appendChild(actions);

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'fl-ts-toast-close';
      closeBtn.innerHTML = '&times;';
      closeBtn.title = 'Закрыть';
      const cleanupBlobIfUnused = () => {
        if (this.lastBlobUrl === previewUrl && !document.getElementById('fl-ts-toast') && !document.getElementById('fl-ts-lightbox')) {
          URL.revokeObjectURL(previewUrl);
          this.lastBlobUrl = null;
        }
      };

      closeBtn.addEventListener('click', () => {
        toast.remove();
        cleanupBlobIfUnused();
      });

      toast.appendChild(thumb);
      toast.appendChild(body);
      toast.appendChild(closeBtn);
      document.body.appendChild(toast);

      this.toastTimer = setTimeout(() => {
        if (toast.isConnected) toast.remove();
        cleanupBlobIfUnused();
      }, 6500);
    },

    showErrorToast(message) {
      const existing = document.getElementById('fl-ts-toast');
      if (existing) existing.remove();
      if (this.toastTimer) clearTimeout(this.toastTimer);

      const toast = document.createElement('div');
      toast.id = 'fl-ts-toast';
      toast.className = 'fl-ts-toast fl-ts-toast-error';
      toast.setAttribute('data-fl-ts-ui', 'true');
      toast.textContent = message;
      document.body.appendChild(toast);

      this.toastTimer = setTimeout(() => {
        if (toast.isConnected) toast.remove();
      }, 4000);
    },

    openPreviewLightbox(previewUrl, blob, filename) {
      const existing = document.getElementById('fl-ts-lightbox');
      if (existing) existing.remove();

      const overlay = document.createElement('div');
      overlay.id = 'fl-ts-lightbox';
      overlay.className = 'fl-ts-lightbox';
      overlay.setAttribute('data-fl-ts-ui', 'true');

      const panel = document.createElement('div');
      panel.className = 'fl-ts-lightbox-panel';

      const bar = document.createElement('div');
      bar.className = 'fl-ts-lightbox-bar';

      const heading = document.createElement('span');
      heading.className = 'fl-ts-lightbox-title';
      heading.textContent = 'Скриншот вопроса (полный размер)';

      const barActions = document.createElement('div');
      barActions.className = 'fl-ts-lightbox-actions';

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'fl-ts-toast-btn';
      copyBtn.textContent = 'Копировать';
      copyBtn.addEventListener('click', async () => {
        const ok = await this.copyBlobToClipboard(blob);
        copyBtn.textContent = ok ? 'Скопировано!' : 'Ошибка буфера';
        setTimeout(() => { copyBtn.textContent = 'Копировать'; }, 1500);
      });

      const dlBtn = document.createElement('button');
      dlBtn.type = 'button';
      dlBtn.className = 'fl-ts-toast-btn fl-ts-toast-btn-primary';
      dlBtn.textContent = 'Скачать PNG';
      dlBtn.addEventListener('click', () => this.triggerDownload(blob, filename));

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'fl-ts-toast-close';
      closeBtn.innerHTML = '&times;';
      const onEsc = (e) => {
        if (e.key === 'Escape') closeLightbox();
      };

      const closeLightbox = () => {
        overlay.remove();
        document.removeEventListener('keydown', onEsc);
        if (this.lastBlobUrl === previewUrl && !document.getElementById('fl-ts-toast')) {
          URL.revokeObjectURL(previewUrl);
          this.lastBlobUrl = null;
        }
      };

      closeBtn.addEventListener('click', closeLightbox);

      barActions.appendChild(copyBtn);
      barActions.appendChild(dlBtn);
      barActions.appendChild(closeBtn);
      bar.appendChild(heading);
      bar.appendChild(barActions);

      const imgWrap = document.createElement('div');
      imgWrap.className = 'fl-ts-lightbox-scroll';
      const img = document.createElement('img');
      img.src = previewUrl;
      img.alt = 'Скриншот вопроса';
      imgWrap.appendChild(img);

      panel.appendChild(bar);
      panel.appendChild(imgWrap);
      overlay.appendChild(panel);

      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeLightbox();
      });

      document.addEventListener('keydown', onEsc);
      document.body.appendChild(overlay);
    }
  };

  TestScreenshotModule.init();
})();
