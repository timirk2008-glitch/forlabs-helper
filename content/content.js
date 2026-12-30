/**
 * Forlabs Helper — Modular Content Script Engine
 * Supports independently toggleable features with zero cross-interference.
 */

(function () {
  'use strict';

  // =========================================================================
  // Zero-Transition State Switch Engine
  // Completely suppresses CSS transitions and animations during any interface state change.
  // =========================================================================
  function runWithoutTransitions(action) {
    const disableStyle = document.createElement('style');
    disableStyle.setAttribute('data-forlabs-instant-switch', 'true');
    disableStyle.textContent = `
      *, *::before, *::after {
        -webkit-transition: none !important;
        -moz-transition: none !important;
        -o-transition: none !important;
        -ms-transition: none !important;
        transition: none !important;
        -webkit-animation: none !important;
        -moz-animation: none !important;
        -o-animation: none !important;
        -ms-animation: none !important;
        animation: none !important;
      }
    `;
    const target = document.head || document.documentElement;
    if (target) {
      target.appendChild(disableStyle);
    }

    try {
      action();
    } finally {
      // Force immediate synchronous layout and computed style recalculation
      if (document.body) {
        void document.body.offsetHeight;
      } else if (document.documentElement) {
        void document.documentElement.offsetHeight;
      }

      // Keep transitions suppressed across render frames to let layout fully settle
      setTimeout(() => {
        try {
          if (disableStyle.parentNode) {
            disableStyle.parentNode.removeChild(disableStyle);
          }
        } catch (e) {}
      }, 80);
    }
  }

  // =========================================================================
  // Module 1: Dark Theme Engine
  // =========================================================================
  const DarkThemeModule = {
    id: 'darkTheme',
    STORAGE_KEY: 'forlabs_dark_theme',
    CLASS_NAME: 'forlabs-dark-theme',
    BUTTON_ID: 'forlabs-theme-toggle-btn',
    isEnabled: true,

    init() {
      // 1. Synchronous anti-FOUC check via localStorage
      try {
        const cached = localStorage.getItem(this.STORAGE_KEY);
        this.isEnabled = cached !== 'false';
      } catch (e) {
        this.isEnabled = true;
      }

      this.applyClass(this.isEnabled);
      this.initButtonObserver();
    },

    applyClass(enable) {
      const effectiveDark = Boolean(enable) || (typeof ColorThemesModule !== 'undefined' && ColorThemesModule.isForceDarkActive());
      if (effectiveDark) {
        document.documentElement.classList.add(this.CLASS_NAME);
      } else {
        document.documentElement.classList.remove(this.CLASS_NAME);
      }
    },

    setState(enable, saveToStorage = true) {
      this.isEnabled = Boolean(enable);

      runWithoutTransitions(() => {
        this.applyClass(this.isEnabled);
      });

      try {
        localStorage.setItem(this.STORAGE_KEY, this.isEnabled ? 'true' : 'false');
      } catch (e) {
        // Handled silently
      }

      if (saveToStorage && typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ [this.id]: this.isEnabled });
      }

      this.updateButtonUI();
    },

    toggle() {
      this.setState(!this.isEnabled, true);
    },

    initButtonObserver() {
      let rafId = null;
      const tryInject = () => {
        if (document.getElementById(this.BUTTON_ID)) {
          return;
        }
        const controlBar = document.querySelector('.lm-control-bar');
        if (controlBar) {
          this.injectButton(controlBar);
        }
      };

      const scheduleInject = () => {
        if (document.getElementById(this.BUTTON_ID) || rafId) return;
        rafId = requestAnimationFrame(() => {
          rafId = null;
          tryInject();
        });
      };

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', tryInject, { once: true });
      } else {
        tryInject();
      }

      // Watch for SPA route changes and re-renders (throttled via rAF)
      const observer = new MutationObserver(scheduleInject);
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true
      });
    },

    injectButton(controlBar) {
      if (document.getElementById(this.BUTTON_ID)) {
        return;
      }

      const button = document.createElement('span');
      button.id = this.BUTTON_ID;
      button.className = 'lm-control-bar-item forlabs-theme-toggle-btn';
      button.setAttribute('role', 'button');
      button.setAttribute('tabindex', '0');

      button.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.toggle();
      });

      button.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          this.toggle();
        }
      });

      // Insert strictly to the left of the Profile link
      const profileLink = controlBar.querySelector('a[href*="profile"]');
      if (profileLink) {
        controlBar.insertBefore(button, profileLink);
      } else if (controlBar.firstElementChild) {
        controlBar.insertBefore(button, controlBar.firstElementChild);
      } else {
        controlBar.appendChild(button);
      }

      this.updateButtonUI(button);
    },

    updateButtonUI(btnElement) {
      const button = btnElement || document.getElementById(this.BUTTON_ID);
      if (!button) return;

      const forcedDark = typeof ColorThemesModule !== 'undefined' && ColorThemesModule.isForceDarkActive();
      const effectiveDark = this.isEnabled || forcedDark;
      const title = forcedDark
        ? 'Тёмная тема (закреплена выбранной темой)'
        : (effectiveDark ? 'Тёмная тема (включена)' : 'Светлая тема (включена)');
      const iconClass = effectiveDark ? 'fa-sun-o' : 'fa-moon-o';

      button.title = title;
      button.setAttribute('aria-label', title);

      let icon = button.querySelector('span.fa');
      if (!icon) {
        icon = document.createElement('span');
        icon.className = `fa ${iconClass}`;
        button.appendChild(icon);
      } else {
        icon.className = `fa ${iconClass}`;
      }
    }
  };

  // =========================================================================
  // Module 2: UI Fixes & Glitch Repairs (ui-select, alignments, etc.)
  // =========================================================================
  const UiFixesModule = {
    id: 'uiFixes',
    STORAGE_KEY: 'forlabs_ui_fixes',
    CLASS_NAME: 'forlabs-ui-fixes',
    isEnabled: true,

    init() {
      try {
        const cached = localStorage.getItem(this.STORAGE_KEY);
        this.isEnabled = cached !== 'false';
      } catch (e) {
        this.isEnabled = true;
      }

      this.applyClass(this.isEnabled);
    },

    applyClass(enable) {
      if (enable) {
        document.documentElement.classList.add(this.CLASS_NAME);
      } else {
        document.documentElement.classList.remove(this.CLASS_NAME);
      }
    },

    setState(enable, saveToStorage = true) {
      this.isEnabled = Boolean(enable);

      runWithoutTransitions(() => {
        this.applyClass(this.isEnabled);
      });

      try {
        localStorage.setItem(this.STORAGE_KEY, this.isEnabled ? 'true' : 'false');
      } catch (e) {
        // Handled silently
      }

      if (saveToStorage && typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ [this.id]: this.isEnabled });
      }
    }
  };

  // =========================================================================
  // Module 3: Navigation & Hamburger Menu Customization
  // Supports: 'original' (default) | 'compact' (hover) | 'header' (top bar)
  // =========================================================================
  const MenuCustomizationModule = {
    id: 'menuStyle',
    STORAGE_KEY: 'forlabs_menu_style',
    currentStyle: 'original',
    observer: null,
    syncRaf: null,

    init() {
      // 1. Synchronous anti-FOUC check via localStorage
      try {
        const cached = localStorage.getItem(this.STORAGE_KEY);
        if (cached && ['original', 'compact', 'header'].includes(cached)) {
          this.currentStyle = cached;
        } else {
          this.currentStyle = 'original';
        }
      } catch (e) {
        this.currentStyle = 'original';
      }

      this.applyClass(this.currentStyle);
      this.initHeaderNavSync();
      this.initClickOutsideListener();
    },

    applyClass(style) {
      document.documentElement.classList.remove(
        'forlabs-menu-original',
        'forlabs-menu-compact',
        'forlabs-menu-header'
      );
      if (style === 'compact') {
        document.documentElement.classList.add('forlabs-menu-compact');
      } else if (style === 'header') {
        document.documentElement.classList.add('forlabs-menu-header');
      } else {
        document.documentElement.classList.add('forlabs-menu-original');
      }
    },

    setStyle(style, saveToStorage = true) {
      if (!['original', 'compact', 'header'].includes(style)) return;
      this.currentStyle = style;

      runWithoutTransitions(() => {
        this.applyClass(this.currentStyle);
        this.updateHeaderNav();
      });

      try {
        localStorage.setItem(this.STORAGE_KEY, this.currentStyle);
      } catch (e) {
        // Handled silently
      }

      if (saveToStorage && typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ [this.id]: this.currentStyle });
      }
    },

    initHeaderNavSync() {
      const scheduleSync = () => {
        if (this.currentStyle !== 'header' || this.syncRaf) return;
        this.syncRaf = requestAnimationFrame(() => {
          this.syncRaf = null;
          if (this.currentStyle === 'header') {
            this.updateHeaderNav();
          }
        });
      };

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => this.updateHeaderNav(), { once: true });
      } else {
        this.updateHeaderNav();
      }

      window.addEventListener('resize', () => {
        if (this.currentStyle === 'header') {
          this.positionHeaderSections();
        }
      }, { passive: true });

      // Observe DOM for Angular rendering of menu items or route changes (throttled via rAF)
      if (!this.observer) {
        this.observer = new MutationObserver((mutations) => {
          if (this.currentStyle !== 'header') return;
          const relevant = mutations.some((m) => {
            const t = m.target;
            return !(t && t.closest && t.closest('#forlabs-header-sections'));
          });
          if (relevant) scheduleSync();
        });

        this.observer.observe(document.documentElement, {
          childList: true,
          subtree: true
        });
      }
    },

    initClickOutsideListener() {
      document.addEventListener('click', (e) => {
        if (!e.target.closest('.forlabs-section-item')) {
          document.querySelectorAll('.forlabs-section-item.open').forEach(el => {
            el.classList.remove('open');
          });
        }
      });
    },

    updateHeaderNav() {
      const existingSections = document.getElementById('forlabs-header-sections');

      if (this.currentStyle !== 'header') {
        if (existingSections) existingSections.remove();
        return;
      }

      const controlBar = document.querySelector('.lm-container-header .lm-control-bar');
      if (!controlBar) return;

      const menuList = document.querySelector('.lm-menu-list');
      if (!menuList) return;

      const menuItems = menuList.querySelectorAll('.lm-menu-list-item');
      if (!menuItems || menuItems.length === 0) return;

      // Extract menu data from LMS Angular elements
      const itemsData = [];
      menuItems.forEach((itemEl, idx) => {
        const link = itemEl.querySelector(':scope > a');
        if (!link) return;

        const iconEl = link.querySelector('.lm-menu-list-item-icon');
        const iconHtml = iconEl ? iconEl.innerHTML.trim() : '';
        const label = link.getAttribute('title') || link.innerText.trim();
        const badgeEl = link.querySelector('.badge');
        const badgeText = badgeEl ? badgeEl.innerText.trim() : '';
        const isActive = itemEl.classList.contains('active');
        const href = link.getAttribute('href') || link.getAttribute('ng-href') || '#';

        // Check for subitems
        const subList = itemEl.querySelector('.lm-menu-sub-list');
        const subitemsData = [];
        if (subList) {
          const subItemEls = subList.querySelectorAll('.lm-menu-sub-list-item');
          subItemEls.forEach((subEl, subIdx) => {
            const subLink = subEl.querySelector('a');
            if (!subLink) return;
            const subIconEl = subLink.querySelector('.lm-menu-list-item-icon');
            const subIconHtml = subIconEl ? subIconEl.innerHTML.trim() : '';
            const subLabel = subLink.getAttribute('title') || subLink.innerText.trim();
            const subHref = subLink.getAttribute('href') || subLink.getAttribute('ng-href') || '#';
            const isSubActive = subEl.classList.contains('active');
            subitemsData.push({
              index: subIdx,
              subEl,
              subLink,
              label: subLabel,
              href: subHref,
              iconHtml: subIconHtml,
              isActive: isSubActive
            });
          });
        }

        itemsData.push({
          index: idx,
          itemEl,
          link,
          label,
          href,
          iconHtml,
          badgeText,
          isActive,
          hasSubmenu: subitemsData.length > 0,
          submenu: subitemsData
        });
      });

      // Skip DOM rebuild & layout reflow when items and active states are unchanged
      const currentSignature = itemsData.map(d => `${d.label}:${d.isActive}:${d.badgeText}:${d.submenu.map(s => s.isActive).join(',')}`).join('|');
      if (existingSections && existingSections.dataset.signature === currentSignature) {
        return;
      }

      let sectionsGroup = existingSections;
      if (!sectionsGroup) {
        sectionsGroup = document.createElement('div');
        sectionsGroup.id = 'forlabs-header-sections';
        sectionsGroup.className = 'forlabs-header-sections-group';
      }
      sectionsGroup.dataset.signature = currentSignature;

      // Build HTML: section buttons look identical to .lm-control-bar-item
      sectionsGroup.innerHTML = itemsData.map(item => `
        <div class="forlabs-section-item ${item.isActive ? 'active' : ''} ${item.hasSubmenu ? 'with-dropdown' : ''}" data-index="${item.index}">
          <span class="lm-control-bar-item forlabs-section-btn ${item.isActive ? 'active' : ''}" role="button" tabindex="0" title="${this.escapeHtml(item.label)}" aria-label="${this.escapeHtml(item.label)}">
            ${item.iconHtml}
            ${item.badgeText ? `<span class="forlabs-section-badge">${this.escapeHtml(item.badgeText)}</span>` : ''}
            ${item.hasSubmenu ? `<span class="forlabs-dropdown-caret fa fa-caret-down"></span>` : ''}
          </span>
          ${item.hasSubmenu ? `
            <div class="forlabs-header-dropdown">
              ${item.submenu.map(sub => `
                <a href="${this.escapeHtml(sub.href)}" class="forlabs-header-dropdown-item ${sub.isActive ? 'active' : ''}" data-subindex="${sub.index}" title="${this.escapeHtml(sub.label)}">
                  ${sub.iconHtml ? `<span class="forlabs-header-dropdown-icon">${sub.iconHtml}</span>` : ''}
                  <span>${this.escapeHtml(sub.label)}</span>
                </a>
              `).join('')}
            </div>
          ` : ''}
        </div>
      `).join('');

      // Insert sectionsGroup directly into .lm-container-header
      const containerHeader = controlBar.closest('.lm-container-header') || controlBar.parentElement;
      if (containerHeader && sectionsGroup.parentElement !== containerHeader) {
        containerHeader.appendChild(sectionsGroup);
      }

      // Attach click events to drive native Angular navigation
      sectionsGroup.querySelectorAll('.forlabs-section-item').forEach(wrapper => {
        const idx = parseInt(wrapper.getAttribute('data-index'), 10);
        const data = itemsData[idx];
        if (!data) return;

        const btn = wrapper.querySelector('.forlabs-section-btn');
        if (data.hasSubmenu) {
          // If has submenu, toggle dropdown on button click
          btn?.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const wasOpen = wrapper.classList.contains('open');
            document.querySelectorAll('.forlabs-section-item.open').forEach(el => el.classList.remove('open'));
            if (!wasOpen) {
              wrapper.classList.add('open');
            }
          });

          // Submenu items click
          wrapper.querySelectorAll('.forlabs-header-dropdown-item').forEach(subLinkEl => {
            const subIdx = parseInt(subLinkEl.getAttribute('data-subindex'), 10);
            const subData = data.submenu[subIdx];
            subLinkEl.addEventListener('click', (e) => {
              e.preventDefault();
              e.stopPropagation();
              wrapper.classList.remove('open');
              if (subData && subData.subLink) {
                subData.subLink.click();
              }
            });
          });
        } else {
          btn?.addEventListener('click', (e) => {
            e.preventDefault();
            if (data.link) {
              data.link.click();
            }
          });
        }
      });

      this.positionHeaderSections();
    },

    positionHeaderSections() {
      if (this.currentStyle !== 'header') return;

      const sectionsGroup = document.getElementById('forlabs-header-sections');
      if (!sectionsGroup) return;

      const containerHeader = document.querySelector('.lm-container-header');
      if (!containerHeader) return;

      const headerRect = containerHeader.getBoundingClientRect();
      if (!headerRect.width) return;

      // 1. Left boundary: right edge of the search bar input/control
      const searchControl = containerHeader.querySelector('.lm-search-control') ||
                            containerHeader.querySelector('.lm-global-search') ||
                            document.querySelector('#global-search-input-control');

      let leftBoundary = 0;
      if (searchControl) {
        const searchRect = searchControl.getBoundingClientRect();
        leftBoundary = searchRect.right - headerRect.left;
      } else {
        leftBoundary = 375;
      }

      // 2. Right boundary: left edge of the right controls group (theme toggle, profile, logout)
      const controlBar = containerHeader.querySelector('.lm-control-bar');
      let rightBoundary = headerRect.width;
      if (controlBar) {
        const controlRect = controlBar.getBoundingClientRect();
        rightBoundary = controlRect.left - headerRect.left;
      }

      // 3. Center sectionsGroup in the space between leftBoundary and rightBoundary
      const availableSpace = rightBoundary - leftBoundary;
      const sectionsWidth = sectionsGroup.offsetWidth || (sectionsGroup.children.length * 50) || 300;

      if (availableSpace > sectionsWidth) {
        const targetLeft = Math.round(leftBoundary + (availableSpace - sectionsWidth) / 2);
        sectionsGroup.style.left = `${targetLeft}px`;
      } else {
        sectionsGroup.style.left = `${Math.max(10, Math.round(leftBoundary + 10))}px`;
      }
    },

    escapeHtml(str) {
      if (!str) return '';
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }
  };

  // =========================================================================
  // Module 4: Custom Scrollbar Engine
  // =========================================================================
  const CustomScrollbarModule = {
    id: 'customScrollbar',
    STORAGE_KEY: 'forlabs_custom_scrollbar',
    CLASS_NAME: 'forlabs-custom-scrollbar',
    isEnabled: true,

    init() {
      try {
        const cached = localStorage.getItem(this.STORAGE_KEY);
        this.isEnabled = cached !== 'false';
      } catch (e) {
        this.isEnabled = true;
      }
      this.applyClass(this.isEnabled);
    },

    applyClass(enable) {
      if (enable) {
        document.documentElement.classList.add(this.CLASS_NAME);
      } else {
        document.documentElement.classList.remove(this.CLASS_NAME);
      }
    },

    setState(enable, saveToStorage = true) {
      this.isEnabled = Boolean(enable);

      runWithoutTransitions(() => {
        this.applyClass(this.isEnabled);
      });

      try {
        localStorage.setItem(this.STORAGE_KEY, this.isEnabled ? 'true' : 'false');
      } catch (e) {
        // Handled silently
      }

      if (saveToStorage && typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ [this.id]: this.isEnabled });
      }
    },

    toggle() {
      this.setState(!this.isEnabled, true);
    }
  };

  // =========================================================================
  // Module 5: Rounded Interface Engine (Скругленный интерфейс)
  // =========================================================================
  const RoundedInterfaceModule = {
    id: 'roundedInterface',
    STORAGE_KEY: 'forlabs_rounded_interface',
    CLASS_NAME: 'forlabs-rounded-interface',
    isEnabled: false,

    init() {
      try {
        const cached = localStorage.getItem(this.STORAGE_KEY);
        this.isEnabled = cached === 'true';
      } catch (e) {
        this.isEnabled = false;
      }
      this.applyClass(this.isEnabled);
    },

    applyClass(enable) {
      const effectiveRounded = Boolean(enable) && !(typeof ColorThemesModule !== 'undefined' && ColorThemesModule.isForceSquareActive());
      if (effectiveRounded) {
        document.documentElement.classList.add(this.CLASS_NAME);
      } else {
        document.documentElement.classList.remove(this.CLASS_NAME);
      }
    },

    setState(enable, saveToStorage = true) {
      this.isEnabled = Boolean(enable);

      runWithoutTransitions(() => {
        this.applyClass(this.isEnabled);
      });

      try {
        localStorage.setItem(this.STORAGE_KEY, this.isEnabled ? 'true' : 'false');
      } catch (e) {
        // Handled silently
      }

      if (saveToStorage && typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ [this.id]: this.isEnabled });
      }
    },

    toggle() {
      this.setState(!this.isEnabled, true);
    }
  };

  // =========================================================================
  // Module 6: Color Themes Engine + Module 7: Custom User Palette (Feature #7)
  // Supports presets: 'default' | 'purple' | 'vkusno' AND custom palette override
  // =========================================================================
  const CustomPaletteModule = {
    id: 'customPalette',
    COLORS_ID: 'customPaletteColors',
    STORAGE_KEY: 'forlabs_custom_palette_enabled',
    COLORS_STORAGE_KEY: 'forlabs_custom_palette_colors',
    isEnabled: false,
    DEFAULT_COLORS: {
      primary: '#10b981',
      sidebar: '#064e3b',
      link: '#34d399',
      scrollbar: '#10b981',
      customBg: false,
      darkBg: '#111615',
      lightBg: '#f3f8f6'
    },
    colors: null,
    CSS_VARS: [
      '--fl-theme-primary',
      '--fl-theme-primary-hover',
      '--fl-theme-primary-active',
      '--fl-theme-primary-gradient',
      '--fl-theme-accent',
      '--fl-theme-accent-hover',
      '--fl-theme-accent-light',
      '--fl-theme-accent-glow',
      '--fl-theme-sidebar-bg',
      '--fl-theme-sidebar-header',
      '--fl-theme-sidebar-sub',
      '--fl-theme-sidebar-footer',
      '--fl-theme-link-dark',
      '--fl-theme-link-light',
      '--fl-theme-scrollbar-thumb',
      '--fl-theme-scrollbar-thumb-hover',
      '--fl-custom-dark-page',
      '--fl-custom-dark-card',
      '--fl-custom-dark-header',
      '--fl-custom-dark-hover',
      '--fl-custom-dark-active',
      '--fl-custom-dark-border',
      '--fl-custom-dark-grid',
      '--fl-custom-light-page'
    ],

    init() {
      this.colors = { ...this.DEFAULT_COLORS };
      try {
        this.isEnabled = localStorage.getItem(this.STORAGE_KEY) === 'true';
        const rawColors = localStorage.getItem(this.COLORS_STORAGE_KEY);
        if (rawColors) {
          const parsed = JSON.parse(rawColors);
          if (parsed && typeof parsed === 'object') {
            this.colors = { ...this.DEFAULT_COLORS, ...parsed };
          }
        }
      } catch (e) {
        this.isEnabled = false;
      }
      this.applyStyles();
    },

    hexToRgb(hex) {
      const m = String(hex || '').trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
      if (!m) return { r: 16, g: 185, b: 129 };
      let h = m[1];
      if (h.length === 3) h = h.split('').map((c) => c + c).join('');
      return {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16)
      };
    },

    clamp(v) {
      return Math.max(0, Math.min(255, Math.round(v)));
    },

    rgbToHex(r, g, b) {
      return '#' + [r, g, b].map((v) => this.clamp(v).toString(16).padStart(2, '0')).join('');
    },

    shiftHex(hex, amount) {
      const { r, g, b } = this.hexToRgb(hex);
      if (amount >= 0) {
        const f = amount / 100;
        return this.rgbToHex(r + (255 - r) * f, g + (255 - g) * f, b + (255 - b) * f);
      }
      const f = 1 + amount / 100;
      return this.rgbToHex(r * f, g * f, b * f);
    },

    rgba(hex, alpha) {
      const { r, g, b } = this.hexToRgb(hex);
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    },

    applyStyles() {
      const root = document.documentElement;
      if (!this.isEnabled) {
        root.classList.remove('forlabs-theme-custom', 'forlabs-custom-bg-enabled');
        for (const v of this.CSS_VARS) {
          root.style.removeProperty(v);
        }
        return;
      }

      const c = { ...this.DEFAULT_COLORS, ...(this.colors || {}) };
      const primaryHover = this.shiftHex(c.primary, 12);
      const primaryActive = this.shiftHex(c.primary, -18);
      const accentHover = this.shiftHex(c.primary, 20);
      const sidebarHeader = this.shiftHex(c.sidebar, -34);
      const sidebarSub = this.shiftHex(c.sidebar, -18);
      const linkLight = this.shiftHex(c.link, -24);
      const scrollHover = this.shiftHex(c.scrollbar, 16);

      // Remove preset classes so custom palette cleanly owns the styling
      for (const t of ColorThemesModule.supportedThemes) {
        root.classList.remove(`forlabs-theme-${t}`);
      }
      root.classList.add('forlabs-theme-custom');
      DarkThemeModule.applyClass(DarkThemeModule.isEnabled);
      DarkThemeModule.updateButtonUI();
      RoundedInterfaceModule.applyClass(RoundedInterfaceModule.isEnabled);

      root.style.setProperty('--fl-theme-primary', c.primary);
      root.style.setProperty('--fl-theme-primary-hover', primaryHover);
      root.style.setProperty('--fl-theme-primary-active', primaryActive);
      root.style.setProperty('--fl-theme-primary-gradient', `linear-gradient(180deg, ${primaryHover}, ${c.primary} 6%, ${primaryActive})`);
      root.style.setProperty('--fl-theme-accent', c.primary);
      root.style.setProperty('--fl-theme-accent-hover', accentHover);
      root.style.setProperty('--fl-theme-accent-light', this.rgba(c.primary, 0.16));
      root.style.setProperty('--fl-theme-accent-glow', this.rgba(c.primary, 0.38));

      root.style.setProperty('--fl-theme-sidebar-bg', c.sidebar);
      root.style.setProperty('--fl-theme-sidebar-header', sidebarHeader);
      root.style.setProperty('--fl-theme-sidebar-sub', sidebarSub);
      root.style.setProperty('--fl-theme-sidebar-footer', c.sidebar);

      root.style.setProperty('--fl-theme-link-dark', c.link);
      root.style.setProperty('--fl-theme-link-light', linkLight);
      root.style.setProperty('--fl-theme-scrollbar-thumb', c.scrollbar);
      root.style.setProperty('--fl-theme-scrollbar-thumb-hover', scrollHover);

      if (c.customBg) {
        root.classList.add('forlabs-custom-bg-enabled');
        root.style.setProperty('--fl-custom-dark-page', c.darkBg);
        root.style.setProperty('--fl-custom-dark-card', this.shiftHex(c.darkBg, 6));
        root.style.setProperty('--fl-custom-dark-header', this.shiftHex(c.darkBg, 4));
        root.style.setProperty('--fl-custom-dark-hover', this.shiftHex(c.darkBg, 11));
        root.style.setProperty('--fl-custom-dark-active', this.shiftHex(c.darkBg, 14));
        root.style.setProperty('--fl-custom-dark-border', this.shiftHex(c.darkBg, 15));
        root.style.setProperty('--fl-custom-dark-grid', this.shiftHex(c.darkBg, 20));
        root.style.setProperty('--fl-custom-light-page', c.lightBg);
      } else {
        root.classList.remove('forlabs-custom-bg-enabled');
        root.style.removeProperty('--fl-custom-dark-page');
        root.style.removeProperty('--fl-custom-dark-card');
        root.style.removeProperty('--fl-custom-dark-header');
        root.style.removeProperty('--fl-custom-dark-hover');
        root.style.removeProperty('--fl-custom-dark-active');
        root.style.removeProperty('--fl-custom-dark-border');
        root.style.removeProperty('--fl-custom-dark-grid');
        root.style.removeProperty('--fl-custom-light-page');
      }
    },

    setState(enable, saveToStorage = true) {
      this.isEnabled = Boolean(enable);
      runWithoutTransitions(() => {
        if (this.isEnabled) {
          this.applyStyles();
        } else {
          this.applyStyles();
          ColorThemesModule.applyClass(ColorThemesModule.currentTheme);
        }
      });

      try {
        localStorage.setItem(this.STORAGE_KEY, this.isEnabled ? 'true' : 'false');
      } catch (e) {}

      if (saveToStorage && typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ [this.id]: this.isEnabled });
      }
    },

    setColors(newColors, saveToStorage = true) {
      if (!newColors || typeof newColors !== 'object') return;
      this.colors = { ...this.DEFAULT_COLORS, ...this.colors, ...newColors };
      if (this.isEnabled) {
        this.applyStyles();
      }
      try {
        localStorage.setItem(this.COLORS_STORAGE_KEY, JSON.stringify(this.colors));
      } catch (e) {}
      if (saveToStorage && typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ [this.COLORS_ID]: this.colors });
      }
    }
  };

  const ColorThemesModule = {
    id: 'colorTheme',
    STORAGE_KEY: 'forlabs_color_theme',
    currentTheme: 'default',
    supportedThemes: ['default', 'purple', 'vkusno', 'obsidian', 'cyberpunk'],

    init() {
      try {
        const cached = localStorage.getItem(this.STORAGE_KEY);
        if (cached && this.supportedThemes.includes(cached)) {
          this.currentTheme = cached;
        } else {
          this.currentTheme = 'default';
        }
      } catch (e) {
        this.currentTheme = 'default';
      }

      this.setupLandingAssets();
      if (!CustomPaletteModule.isEnabled) {
        this.applyClass(this.currentTheme);
      }
    },

    setupLandingAssets() {
      try {
        if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL) {
          const bgUrl = chrome.runtime.getURL('content/IWent.png');
          document.documentElement.style.setProperty('--fl-vkusno-landing-bg', `url("${bgUrl}")`);
        }
      } catch (e) {
        // Handled silently
      }

      const markLanding = () => {
        if (
          location.pathname === '/' ||
          location.pathname === '' ||
          location.pathname === '/index.php' ||
          location.pathname === '/index.html' ||
          document.querySelector('.bg-pale') ||
          document.querySelector('.big-logo')
        ) {
          document.documentElement.classList.add('forlabs-landing-page');
          if (document.body) {
            document.body.classList.add('forlabs-landing-body');
          }
        }
      };

      markLanding();
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', markLanding, { once: true });
      }
    },

    isForceDarkActive() {
      return !CustomPaletteModule.isEnabled && (this.currentTheme === 'obsidian' || this.currentTheme === 'cyberpunk');
    },

    isForceSquareActive() {
      return !CustomPaletteModule.isEnabled && this.currentTheme === 'cyberpunk';
    },

    applyClass(theme) {
      if (CustomPaletteModule.isEnabled) {
        CustomPaletteModule.applyStyles();
        return;
      }
      document.documentElement.classList.remove('forlabs-theme-custom', 'forlabs-custom-bg-enabled');
      for (const t of this.supportedThemes) {
        document.documentElement.classList.remove(`forlabs-theme-${t}`);
      }
      document.documentElement.classList.add(`forlabs-theme-${theme}`);
      // Force dark mode whenever PH (obsidian) or Cyberpunk 2077 theme is active
      DarkThemeModule.applyClass(DarkThemeModule.isEnabled);
      DarkThemeModule.updateButtonUI();
      // Suppress Rounded Interface whenever Cyberpunk 2077 theme is active
      RoundedInterfaceModule.applyClass(RoundedInterfaceModule.isEnabled);
    },

    setTheme(theme, saveToStorage = true) {
      if (!this.supportedThemes.includes(theme)) return;
      this.currentTheme = theme;

      runWithoutTransitions(() => {
        this.applyClass(this.currentTheme);
      });
      if (typeof ScheduleStyleModule !== 'undefined' && ScheduleStyleModule.scheduleSliderSync) {
        ScheduleStyleModule.scheduleSliderSync(true);
      }

      try {
        localStorage.setItem(this.STORAGE_KEY, this.currentTheme);
      } catch (e) {
        // Handled silently
      }

      if (saveToStorage && typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ [this.id]: this.currentTheme });
      }
    }
  };

  // =========================================================================
  // Module 8: Schedule & Subjects Visual Style Engine (Стиль расписания и предметов)
  // Supports: 'default' | 'cards' | 'bento' | 'minimal'
  // Also tracks route class `forlabs-page-studies` on <html> for scoped styling.
  // =========================================================================
  const ScheduleStyleModule = {
    id: 'scheduleStyle',
    STORAGE_KEY: 'forlabs_schedule_style',
    currentStyle: 'default',
    supportedStyles: ['default', 'cards', 'bento', 'minimal'],
    routeObserver: null,
    sliderRaf: null,

    init() {
      try {
        const cached = localStorage.getItem(this.STORAGE_KEY);
        if (cached && this.supportedStyles.includes(cached)) {
          this.currentStyle = cached;
        } else {
          this.currentStyle = 'default';
        }
      } catch (e) {
        this.currentStyle = 'default';
      }

      this.applyClass(this.currentStyle);
      this.initRouteTracking();
    },

    updatePageRouteClass() {
      const isStudiesPage = /^\/app\/learning\/\d+\/studies\/?$/.test(location.pathname);
      document.documentElement.classList.toggle('forlabs-page-studies', isStudiesPage);
    },

    syncSingleSlider(container, activeSelector, instant = false) {
      if (!container) return;
      if (this.currentStyle === 'default') {
        container.classList.remove('fl-has-slider', 'fl-seg-animated');
        container.removeAttribute('data-fl-pill-sig');
        container.style.removeProperty('--fl-pill-x');
        container.style.removeProperty('--fl-pill-y');
        container.style.removeProperty('--fl-pill-w');
        container.style.removeProperty('--fl-pill-h');
        return;
      }

      // Bind a lightweight per-container observer for instant class (.active) updates
      if (!container._flSliderBound) {
        container._flSliderBound = true;
        const obs = new MutationObserver(() => {
          this.scheduleSliderSync(false);
        });
        obs.observe(container, {
          attributes: true,
          attributeFilter: ['class'],
          childList: true,
          subtree: true
        });
        container.addEventListener('click', () => {
          this.scheduleSliderSync(false);
          setTimeout(() => this.syncSegmentedSliders(false), 30);
        });
        if (typeof ResizeObserver !== 'undefined') {
          const ro = new ResizeObserver(() => this.scheduleSliderSync(true));
          ro.observe(container);
        }
      }

      const activeEl = container.querySelector(activeSelector);
      if (!activeEl || activeEl.offsetWidth === 0) return;

      const x = activeEl.offsetLeft;
      const y = activeEl.offsetTop;
      const w = activeEl.offsetWidth;
      const h = activeEl.offsetHeight;
      const sig = `${x}|${y}|${w}|${h}`;

      if (instant) {
        container.classList.remove('fl-seg-animated');
      }

      if (container.dataset.flPillSig !== sig || !container.classList.contains('fl-has-slider')) {
        container.dataset.flPillSig = sig;
        container.style.setProperty('--fl-pill-x', `${x}px`);
        container.style.setProperty('--fl-pill-y', `${y}px`);
        container.style.setProperty('--fl-pill-w', `${w}px`);
        container.style.setProperty('--fl-pill-h', `${h}px`);
        container.classList.add('fl-has-slider');
      }

      if (!container.classList.contains('fl-seg-animated')) {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (this.currentStyle !== 'default' && container.classList.contains('fl-has-slider')) {
              container.classList.add('fl-seg-animated');
            }
          });
        });
      }
    },

    syncSegmentedSliders(instant = false) {
      document.querySelectorAll('.fl-schedule .schedule-selector .btn-group').forEach((el) => {
        this.syncSingleSlider(el, ':scope > .btn.active', instant);
      });
      if (document.documentElement.classList.contains('forlabs-page-studies')) {
        document.querySelectorAll('.lm-tabs.lm-tabs_classic .lm-tab-container').forEach((el) => {
          this.syncSingleSlider(el, ':scope > .lm-tab-item.active', instant);
        });
      }
    },

    scheduleSliderSync(instant = false) {
      if (this.sliderRaf) cancelAnimationFrame(this.sliderRaf);
      this.sliderRaf = requestAnimationFrame(() => {
        this.sliderRaf = null;
        this.syncSegmentedSliders(instant);
      });
    },

    initRouteTracking() {
      this.updatePageRouteClass();
      window.addEventListener('popstate', () => {
        this.updatePageRouteClass();
        this.scheduleSliderSync(true);
      });
      window.addEventListener('resize', () => this.scheduleSliderSync(true), { passive: true });
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => this.scheduleSliderSync(true));
      }

      const startWatch = () => {
        this.updatePageRouteClass();
        this.scheduleSliderSync(true);
        if (this.routeObserver) return;
        let lastHref = location.pathname;
        this.routeObserver = new MutationObserver(() => {
          if (location.pathname !== lastHref) {
            lastHref = location.pathname;
            this.updatePageRouteClass();
            this.scheduleSliderSync(true);
          } else if (this.currentStyle !== 'default') {
            this.scheduleSliderSync(false);
          }
        });
        this.routeObserver.observe(document.body || document.documentElement, {
          childList: true,
          subtree: true
        });
      };

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', startWatch, { once: true });
      } else {
        startWatch();
      }
    },

    applyClass(style) {
      for (const s of this.supportedStyles) {
        document.documentElement.classList.remove(`forlabs-sched-style-${s}`);
      }
      const safeStyle = this.supportedStyles.includes(style) ? style : 'default';
      document.documentElement.classList.add(`forlabs-sched-style-${safeStyle}`);
    },

    setStyle(style, saveToStorage = true) {
      const safeStyle = this.supportedStyles.includes(style) ? style : 'default';
      this.currentStyle = safeStyle;

      runWithoutTransitions(() => {
        this.applyClass(this.currentStyle);
      });
      this.scheduleSliderSync(true);

      try {
        localStorage.setItem(this.STORAGE_KEY, this.currentStyle);
      } catch (e) {}

      if (saveToStorage && typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ [this.id]: this.currentStyle });
      }
    }
  };

  // =========================================================================
  // Central Module Coordinator
  // =========================================================================
  const ModuleManager = {
    // Initialize customPalette & colorTheme first so darkTheme & roundedInterface
    // read accurate theme force-dark / force-square rules on frame 0 (zero FOUC).
    modules: {
      customPalette: CustomPaletteModule,
      colorTheme: ColorThemesModule,
      darkTheme: DarkThemeModule,
      uiFixes: UiFixesModule,
      menuStyle: MenuCustomizationModule,
      customScrollbar: CustomScrollbarModule,
      roundedInterface: RoundedInterfaceModule,
      scheduleStyle: ScheduleStyleModule
    },

    init() {
      // 1. Initialize all modules synchronously
      for (const key of Object.keys(this.modules)) {
        try {
          this.modules[key].init();
        } catch (err) {
          console.error(`[Forlabs Helper] Failed to init module "${key}":`, err);
        }
      }

      // 2. Sync with chrome.storage.local
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        const defaults = {
          darkTheme: this.modules.darkTheme.isEnabled,
          uiFixes: this.modules.uiFixes.isEnabled,
          menuStyle: this.modules.menuStyle.currentStyle,
          customScrollbar: this.modules.customScrollbar.isEnabled,
          roundedInterface: this.modules.roundedInterface.isEnabled,
          colorTheme: this.modules.colorTheme.currentTheme,
          customPalette: this.modules.customPalette.isEnabled,
          customPaletteColors: this.modules.customPalette.colors,
          scheduleStyle: this.modules.scheduleStyle.currentStyle
        };

        chrome.storage.local.get(defaults, (res) => {
          runWithoutTransitions(() => {
            if (res.customPaletteColors) {
              this.modules.customPalette.setColors(res.customPaletteColors, false);
            }
            if (typeof res.customPalette === 'boolean' && res.customPalette !== this.modules.customPalette.isEnabled) {
              this.modules.customPalette.setState(res.customPalette, false);
            }

            for (const [key, val] of Object.entries(res)) {
              if (key === 'customPalette' || key === 'customPaletteColors') continue;
              if (this.modules[key]) {
                if (key === 'menuStyle' && typeof val === 'string' && val !== this.modules.menuStyle.currentStyle) {
                  try {
                    this.modules.menuStyle.setStyle(val, false);
                  } catch (err) {
                    console.error(`[Forlabs Helper] Error syncing module "${key}":`, err);
                  }
                } else if (key === 'scheduleStyle' && typeof val === 'string' && val !== this.modules.scheduleStyle.currentStyle) {
                  try {
                    this.modules.scheduleStyle.setStyle(val, false);
                  } catch (err) {
                    console.error(`[Forlabs Helper] Error syncing module "${key}":`, err);
                  }
                } else if (key === 'colorTheme' && typeof val === 'string' && val !== this.modules.colorTheme.currentTheme) {
                  try {
                    this.modules.colorTheme.setTheme(val, false);
                  } catch (err) {
                    console.error(`[Forlabs Helper] Error syncing module "${key}":`, err);
                  }
                } else if (typeof val === 'boolean' && val !== this.modules[key].isEnabled) {
                  try {
                    this.modules[key].setState(val, false);
                  } catch (err) {
                    console.error(`[Forlabs Helper] Error syncing module "${key}":`, err);
                  }
                }
              }
            }
          });
        });

        // 3. Listen for live state updates from popup
        chrome.storage.onChanged.addListener((changes, area) => {
          if (area !== 'local') return;

          // Live smooth palette color updates without heavy transition-blocking flash
          if ('customPaletteColors' in changes && changes.customPaletteColors.newValue) {
            try {
              this.modules.customPalette.setColors(changes.customPaletteColors.newValue, false);
            } catch (err) {
              console.error('[Forlabs Helper] Error updating customPaletteColors:', err);
            }
          }

          const hasStructuralChanges = Object.keys(changes).some((k) => k !== 'customPaletteColors');
          if (!hasStructuralChanges) return;

          runWithoutTransitions(() => {
            if ('customPalette' in changes && typeof changes.customPalette.newValue === 'boolean') {
              try {
                this.modules.customPalette.setState(changes.customPalette.newValue, false);
              } catch (err) {
                console.error('[Forlabs Helper] Error updating customPalette:', err);
              }
            }

            for (const [key, change] of Object.entries(changes)) {
              if (key === 'customPalette' || key === 'customPaletteColors') continue;
              if (this.modules[key]) {
                if (key === 'menuStyle' && typeof change.newValue === 'string') {
                  try {
                    this.modules.menuStyle.setStyle(change.newValue, false);
                  } catch (err) {
                    console.error(`[Forlabs Helper] Error updating module "${key}":`, err);
                  }
                } else if (key === 'scheduleStyle' && typeof change.newValue === 'string') {
                  try {
                    this.modules.scheduleStyle.setStyle(change.newValue, false);
                  } catch (err) {
                    console.error(`[Forlabs Helper] Error updating module "${key}":`, err);
                  }
                } else if (key === 'colorTheme' && typeof change.newValue === 'string') {
                  try {
                    this.modules.colorTheme.setTheme(change.newValue, false);
                  } catch (err) {
                    console.error(`[Forlabs Helper] Error updating module "${key}":`, err);
                  }
                } else if (typeof change.newValue === 'boolean') {
                  try {
                    this.modules[key].setState(change.newValue, false);
                  } catch (err) {
                    console.error(`[Forlabs Helper] Error updating module "${key}":`, err);
                  }
                }
              }
            }
          });
        });
      }
    }
  };

  ModuleManager.init();
})();
