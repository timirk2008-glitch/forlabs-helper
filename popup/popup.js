/**
 * Forlabs Helper — Popup Script
 * Unified Forlabs-styled settings controller with integrated Theme Presets & Custom Palette.
 */

document.addEventListener('DOMContentLoaded', () => {
  const DEFAULT_PALETTE = {
    primary: '#0c7087',
    sidebar: '#035063',
    link: '#38bdf8',
    scrollbar: '#0f8dad',
    customBg: false,
    darkBg: '#141619',
    lightBg: '#f3f4f6'
  };

  // Visual preview colors for built-in full themes (shown in color inputs & popup chrome)
  const BUILTIN_THEMES = {
    default:   { label: 'Стандартная',            primary: '#0c7087', sidebar: '#035063', link: '#38bdf8', scrollbar: '#0f8dad', darkBg: '#141619', lightBg: '#f3f4f6' },
    purple:    { label: 'Аметист',                primary: '#7c3aed', sidebar: '#2e1065', link: '#a78bfa', scrollbar: '#8b5cf6', darkBg: '#141619', lightBg: '#f3f4f6' },
    obsidian:  { label: 'Чёрно-оранжевый Forlabs', primary: '#f7971d', sidebar: '#1b1b1b', link: '#f7971d', scrollbar: '#f7971d', darkBg: '#000000', lightBg: '#000000' },
    vkusno:    { label: 'Я хочу Вкусно и точка',  primary: '#ee7203', sidebar: '#193f2d', link: '#ffffff', scrollbar: '#e8410f', darkBg: '#131714', lightBg: '#fbf9f5' },
    cyberpunk: { label: 'Cyberpunk 2077',         primary: '#fcee0a', sidebar: '#0c0910', link: '#00f0ff', scrollbar: '#ff3c41', darkBg: '#09090d', lightBg: '#09090d' }
  };

  // Custom color-only palette presets
  const QUICK_PALETTES = {
    emerald: { label: 'Изумруд', primary: '#10b981', sidebar: '#064e3b', link: '#34d399', scrollbar: '#10b981', darkBg: '#101714', lightBg: '#f3faf7' },
    sunset:  { label: 'Закат',   primary: '#f97316', sidebar: '#431407', link: '#fb923c', scrollbar: '#f97316', darkBg: '#171311', lightBg: '#fdf7f3' },
    sakura:  { label: 'Сакура',  primary: '#ec4899', sidebar: '#500724', link: '#f472b6', scrollbar: '#ec4899', darkBg: '#181216', lightBg: '#fdf4f8' },
    cyber:   { label: 'Кибер',   primary: '#3b82f6', sidebar: '#0f172a', link: '#60a5fa', scrollbar: '#3b82f6', darkBg: '#0e131c', lightBg: '#f2f6fc' }
  };

  // Elements
  const themeToggle = document.getElementById('theme-toggle');
  const uiFixesToggle = document.getElementById('uifixes-toggle');
  const scrollbarToggle = document.getElementById('scrollbar-toggle');
  const roundedToggle = document.getElementById('rounded-toggle');
  const schedCustomToggle = document.getElementById('sched-custom-toggle');
  const teacherNotifToggle = document.getElementById('teacher-notif-toggle');
  const deadlineNotifToggle = document.getElementById('deadline-notif-toggle');
  const schedDeadlinesToggle = document.getElementById('sched-deadlines-toggle');
  const testScreenshotToggle = document.getElementById('test-screenshot-toggle');

  const menuStyleSelect = document.getElementById('menu-style-select');
  const scheduleStyleSelect = document.getElementById('schedule-style-select');

  const customPaletteToggle = document.getElementById('custom-palette-toggle');
  const customPaletteEditor = document.getElementById('custom-palette-editor');
  const paletteStatusDesc = document.getElementById('palette-status-desc');

  const cpPrimary = document.getElementById('cp-primary');
  const cpSidebar = document.getElementById('cp-sidebar');
  const cpLink = document.getElementById('cp-link');
  const cpScrollbar = document.getElementById('cp-scrollbar');
  const cpCustomBg = document.getElementById('cp-custom-bg');
  const cpBgGrid = document.getElementById('cp-bg-grid');
  const cpDarkBg = document.getElementById('cp-dark-bg');
  const cpLightBg = document.getElementById('cp-light-bg');
  const cpAutoBtn = document.getElementById('cp-auto-btn');
  const cpResetBtn = document.getElementById('cp-reset-btn');

  const themeBtns = Array.from(document.querySelectorAll('.fl-preset-btn[data-theme]'));
  const presetBtns = Array.from(document.querySelectorAll('.fl-preset-btn[data-preset]'));

  let state = {
    darkTheme: true,
    roundedInterface: false,
    colorTheme: 'default',
    customPalette: false,
    palettePanelForcedOpen: false,
    colors: { ...DEFAULT_PALETTE }
  };
  let paletteSaveTimer = null;

  // Color helpers
  function hexToRgb(hex) {
    const m = String(hex || '').trim().match(/^#?([0-9a-f]{6})$/i);
    if (!m) return { r: 12, g: 112, b: 135 };
    const h = m[1];
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16)
    };
  }

  function rgbToHex(r, g, b) {
    const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
    return '#' + [r, g, b].map((v) => clamp(v).toString(16).padStart(2, '0')).join('');
  }

  function shiftHex(hex, amount) {
    const { r, g, b } = hexToRgb(hex);
    if (amount >= 0) {
      const f = amount / 100;
      return rgbToHex(r + (255 - r) * f, g + (255 - g) * f, b + (255 - b) * f);
    }
    const f = 1 + amount / 100;
    return rgbToHex(r * f, g * f, b * f);
  }

  function findMatchingQuickPreset(colors) {
    for (const [key, p] of Object.entries(QUICK_PALETTES)) {
      if (
        String(colors.primary).toLowerCase() === p.primary.toLowerCase() &&
        String(colors.sidebar).toLowerCase() === p.sidebar.toLowerCase()
      ) {
        return key;
      }
    }
    return null;
  }

  // Mirror current Forlabs visual theme inside the popup itself
  function syncPopupChrome() {
    const isObsidian = !state.customPalette && state.colorTheme === 'obsidian';
    const isCyberpunk = !state.customPalette && state.colorTheme === 'cyberpunk';
    const effectiveDark = state.darkTheme || isObsidian || isCyberpunk;
    const effectiveRounded = state.roundedInterface && !isObsidian && !isCyberpunk;

    document.documentElement.classList.toggle('fl-dark', effectiveDark);
    document.documentElement.classList.toggle('fl-rounded', effectiveRounded);
    document.documentElement.classList.toggle('fl-theme-obsidian', isObsidian);
    document.documentElement.classList.toggle('fl-theme-cyberpunk', isCyberpunk);

    document.body.classList.toggle('fl-dark', effectiveDark);
    document.body.classList.toggle('fl-rounded', effectiveRounded);
    document.body.classList.toggle('fl-theme-obsidian', isObsidian);
    document.body.classList.toggle('fl-theme-cyberpunk', isCyberpunk);

    const rootStyle = document.body.style;
    if (isObsidian || isCyberpunk) {
      rootStyle.removeProperty('--p-header-bg');
      rootStyle.removeProperty('--p-accent');
    } else if (state.customPalette) {
      rootStyle.setProperty('--p-header-bg', state.colors.sidebar || '#035063');
      rootStyle.setProperty('--p-accent', state.colors.primary || '#0f8dad');
    } else if (BUILTIN_THEMES[state.colorTheme]) {
      const t = BUILTIN_THEMES[state.colorTheme];
      rootStyle.setProperty('--p-header-bg', t.sidebar);
      rootStyle.setProperty('--p-accent', t.primary);
    } else {
      rootStyle.removeProperty('--p-header-bg');
      rootStyle.removeProperty('--p-accent');
    }
  }

  function syncPaletteSectionUI() {
    const isThemingActive = state.customPalette || state.colorTheme !== 'default' || state.palettePanelForcedOpen;
    if (customPaletteToggle) customPaletteToggle.checked = isThemingActive;
    customPaletteEditor?.classList.toggle('hidden', !isThemingActive);

    // Highlight active preset button
    const matchedQuick = state.customPalette ? findMatchingQuickPreset(state.colors) : null;
    themeBtns.forEach((btn) => {
      const id = btn.getAttribute('data-theme');
      btn.classList.toggle('active', !state.customPalette && state.colorTheme === id);
    });
    presetBtns.forEach((btn) => {
      const id = btn.getAttribute('data-preset');
      btn.classList.toggle('active', state.customPalette && matchedQuick === id);
    });

    // Update subtitle status cleanly
    if (paletteStatusDesc) {
      if (state.customPalette) {
        paletteStatusDesc.textContent = matchedQuick
          ? `Палитра: ${QUICK_PALETTES[matchedQuick].label}`
          : 'Настроена пользовательская палитра';
      } else if (state.colorTheme !== 'default' && BUILTIN_THEMES[state.colorTheme]) {
        paletteStatusDesc.textContent = `Тема: ${BUILTIN_THEMES[state.colorTheme].label}`;
      } else {
        paletteStatusDesc.textContent = 'Готовые темы и ручной подбор цветов';
      }
    }

    // Sync color inputs to either custom palette or active built-in theme preview
    const preview = state.customPalette
      ? state.colors
      : { ...DEFAULT_PALETTE, ...(BUILTIN_THEMES[state.colorTheme] || {}) };
    if (cpPrimary) cpPrimary.value = preview.primary;
    if (cpSidebar) cpSidebar.value = preview.sidebar;
    if (cpLink) cpLink.value = preview.link;
    if (cpScrollbar) cpScrollbar.value = preview.scrollbar;
    if (cpCustomBg) cpCustomBg.checked = Boolean(state.customPalette && state.colors.customBg);
    if (cpBgGrid) cpBgGrid.classList.toggle('hidden', !(state.customPalette && state.colors.customBg));
    if (cpDarkBg) cpDarkBg.value = state.colors.darkBg || DEFAULT_PALETTE.darkBg;
    if (cpLightBg) cpLightBg.value = state.colors.lightBg || DEFAULT_PALETTE.lightBg;

    syncPopupChrome();
  }

  function persistPaletteColors(immediate = false) {
    if (paletteSaveTimer) clearTimeout(paletteSaveTimer);
    const save = () => {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({
          customPalette: true,
          colorTheme: 'default',
          customPaletteColors: { ...state.colors }
        });
      }
    };
    if (immediate) save();
    else paletteSaveTimer = setTimeout(save, 60);
  }

  function bindSimpleToggle(el, storageKey, onChangeExtra) {
    el?.addEventListener('change', () => {
      const val = el.checked;
      if (onChangeExtra) onChangeExtra(val);
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ [storageKey]: val });
      }
    });
  }

  // Load initial settings
  const STORAGE_DEFAULTS = {
    darkTheme: true,
    uiFixes: true,
    customScrollbar: true,
    roundedInterface: false,
    menuStyle: 'original',
    scheduleStyle: 'default',
    colorTheme: 'default',
    customPalette: false,
    customPaletteColors: DEFAULT_PALETTE,
    scheduleCustomization: true,
    teacherNotifications: true,
    deadlineNotifications: true,
    scheduleDeadlines: true,
    testScreenshot: true
  };

  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    chrome.storage.local.get(STORAGE_DEFAULTS, (res) => {
      state.darkTheme = Boolean(res.darkTheme);
      state.roundedInterface = Boolean(res.roundedInterface);
      state.colorTheme = BUILTIN_THEMES[res.colorTheme] ? res.colorTheme : 'default';
      state.customPalette = Boolean(res.customPalette);
      state.colors = { ...DEFAULT_PALETTE, ...(res.customPaletteColors || {}) };

      if (themeToggle) themeToggle.checked = state.darkTheme;
      if (uiFixesToggle) uiFixesToggle.checked = Boolean(res.uiFixes);
      if (scrollbarToggle) scrollbarToggle.checked = Boolean(res.customScrollbar);
      if (roundedToggle) roundedToggle.checked = state.roundedInterface;
      if (schedCustomToggle) schedCustomToggle.checked = Boolean(res.scheduleCustomization);
      if (teacherNotifToggle) teacherNotifToggle.checked = Boolean(res.teacherNotifications);
      if (deadlineNotifToggle) deadlineNotifToggle.checked = Boolean(res.deadlineNotifications);
      if (schedDeadlinesToggle) schedDeadlinesToggle.checked = Boolean(res.scheduleDeadlines);
      if (testScreenshotToggle) testScreenshotToggle.checked = Boolean(res.testScreenshot);
      if (menuStyleSelect) menuStyleSelect.value = ['original', 'compact', 'header'].includes(res.menuStyle) ? res.menuStyle : 'original';
      if (scheduleStyleSelect) scheduleStyleSelect.value = ['default', 'cards', 'bento', 'minimal'].includes(res.scheduleStyle) ? res.scheduleStyle : 'default';

      syncPaletteSectionUI();
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if ('darkTheme' in changes) {
        state.darkTheme = Boolean(changes.darkTheme.newValue);
        if (themeToggle) themeToggle.checked = state.darkTheme;
      }
      if ('uiFixes' in changes && uiFixesToggle) uiFixesToggle.checked = Boolean(changes.uiFixes.newValue);
      if ('customScrollbar' in changes && scrollbarToggle) scrollbarToggle.checked = Boolean(changes.customScrollbar.newValue);
      if ('roundedInterface' in changes) {
        state.roundedInterface = Boolean(changes.roundedInterface.newValue);
        if (roundedToggle) roundedToggle.checked = state.roundedInterface;
      }
      if ('scheduleCustomization' in changes && schedCustomToggle) schedCustomToggle.checked = Boolean(changes.scheduleCustomization.newValue);
      if ('teacherNotifications' in changes && teacherNotifToggle) teacherNotifToggle.checked = Boolean(changes.teacherNotifications.newValue);
      if ('deadlineNotifications' in changes && deadlineNotifToggle) deadlineNotifToggle.checked = Boolean(changes.deadlineNotifications.newValue);
      if ('scheduleDeadlines' in changes && schedDeadlinesToggle) schedDeadlinesToggle.checked = Boolean(changes.scheduleDeadlines.newValue);
      if ('testScreenshot' in changes && testScreenshotToggle) testScreenshotToggle.checked = Boolean(changes.testScreenshot.newValue);
      if ('menuStyle' in changes && menuStyleSelect) menuStyleSelect.value = changes.menuStyle.newValue;
      if ('scheduleStyle' in changes && scheduleStyleSelect) scheduleStyleSelect.value = changes.scheduleStyle.newValue;
      if ('colorTheme' in changes) {
        state.colorTheme = BUILTIN_THEMES[changes.colorTheme.newValue] ? changes.colorTheme.newValue : 'default';
      }
      if ('customPalette' in changes) {
        state.customPalette = Boolean(changes.customPalette.newValue);
      }
      if ('customPaletteColors' in changes && changes.customPaletteColors.newValue) {
        state.colors = { ...DEFAULT_PALETTE, ...changes.customPaletteColors.newValue };
      }
      syncPaletteSectionUI();
    });
  }

  // Wire toggles & selects
  bindSimpleToggle(themeToggle, 'darkTheme', (v) => { state.darkTheme = v; syncPopupChrome(); });
  bindSimpleToggle(uiFixesToggle, 'uiFixes');
  bindSimpleToggle(scrollbarToggle, 'customScrollbar');
  bindSimpleToggle(roundedToggle, 'roundedInterface', (v) => { state.roundedInterface = v; syncPopupChrome(); });
  bindSimpleToggle(schedCustomToggle, 'scheduleCustomization');
  bindSimpleToggle(teacherNotifToggle, 'teacherNotifications');
  bindSimpleToggle(deadlineNotifToggle, 'deadlineNotifications');
  bindSimpleToggle(schedDeadlinesToggle, 'scheduleDeadlines');
  bindSimpleToggle(testScreenshotToggle, 'testScreenshot');

  menuStyleSelect?.addEventListener('change', () => {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ menuStyle: menuStyleSelect.value });
    }
  });

  scheduleStyleSelect?.addEventListener('change', () => {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ scheduleStyle: scheduleStyleSelect.value });
    }
  });

  // Master toggle for Unified Themes & Custom Palette panel
  customPaletteToggle?.addEventListener('change', () => {
    const enabled = customPaletteToggle.checked;
    if (enabled) {
      state.palettePanelForcedOpen = true;
      syncPaletteSectionUI();
    } else {
      state.palettePanelForcedOpen = false;
      state.customPalette = false;
      state.colorTheme = 'default';
      syncPaletteSectionUI();
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ customPalette: false, colorTheme: 'default' });
      }
    }
  });

  // Built-in full theme buttons (Стандартная, Аметист, Чёрно-оранжевый Forlabs, Я хочу Вкусно и точка)
  themeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const themeId = btn.getAttribute('data-theme');
      if (!BUILTIN_THEMES[themeId]) return;
      state.colorTheme = themeId;
      state.customPalette = false;
      state.palettePanelForcedOpen = true;
      syncPaletteSectionUI();
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ colorTheme: themeId, customPalette: false });
      }
    });
  });

  // Custom color palette preset buttons (Изумруд, Закат, Сакура, Кибер)
  presetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-preset');
      const preset = QUICK_PALETTES[key];
      if (!preset) return;
      state.colors = { ...state.colors, ...preset };
      state.customPalette = true;
      state.colorTheme = 'default';
      state.palettePanelForcedOpen = true;
      syncPaletteSectionUI();
      persistPaletteColors(true);
    });
  });

  // Manual color pickers automatically switch to customPalette mode
  function onColorInput(key, inputEl) {
    inputEl?.addEventListener('input', () => {
      if (!state.customPalette && BUILTIN_THEMES[state.colorTheme]) {
        state.colors = { ...state.colors, ...BUILTIN_THEMES[state.colorTheme] };
      }
      state.colors[key] = inputEl.value;
      state.customPalette = true;
      state.colorTheme = 'default';
      state.palettePanelForcedOpen = true;
      syncPaletteSectionUI();
      persistPaletteColors(false);
    });
  }

  onColorInput('primary', cpPrimary);
  onColorInput('sidebar', cpSidebar);
  onColorInput('link', cpLink);
  onColorInput('scrollbar', cpScrollbar);
  onColorInput('darkBg', cpDarkBg);
  onColorInput('lightBg', cpLightBg);

  cpCustomBg?.addEventListener('change', () => {
    state.colors.customBg = cpCustomBg.checked;
    state.customPalette = true;
    state.colorTheme = 'default';
    state.palettePanelForcedOpen = true;
    syncPaletteSectionUI();
    persistPaletteColors(true);
  });

  cpAutoBtn?.addEventListener('click', () => {
    const base = cpPrimary?.value || state.colors.primary;
    state.colors.primary = base;
    state.colors.sidebar = shiftHex(base, -62);
    state.colors.link = shiftHex(base, 28);
    state.colors.scrollbar = base;
    state.colors.darkBg = shiftHex(base, -88);
    state.colors.lightBg = shiftHex(base, 93);
    state.customPalette = true;
    state.colorTheme = 'default';
    state.palettePanelForcedOpen = true;
    syncPaletteSectionUI();
    persistPaletteColors(true);
  });

  cpResetBtn?.addEventListener('click', () => {
    state.colors = { ...DEFAULT_PALETTE };
    state.customPalette = false;
    state.colorTheme = 'default';
    state.palettePanelForcedOpen = true;
    syncPaletteSectionUI();
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({
        customPalette: false,
        colorTheme: 'default',
        customPaletteColors: { ...DEFAULT_PALETTE }
      });
    }
  });
});
