/**
 * Forlabs Helper — Shared Optimized API & Data Engine
 * Provides low-overhead, cached, concurrency-limited access to Forlabs internal repositories.
 * Shared across Schedule Customization, Teacher Notifications, and Deadline Alerts.
 */

(function () {
  'use strict';

  const CACHE_KEY = 'forlabs_api_scan_cache_v1';
  const SNAPSHOT_KEY = 'forlabs_assignments_snapshot_v1';
  const READ_NOTIFS_KEY = 'forlabs_read_teacher_notifs_v1';
  const USER_CACHE_SS = 'forlabs_helper_user_cache';

  // Cooldown durations to protect server from any excessive requests
  const RELOAD_COOLDOWN_MS = 5 * 1000;       // On explicit F5 reload: min 5s between full scans
  const NAVIGATE_COOLDOWN_MS = 45 * 1000;    // On regular page open: reuse cache up to 45s
  const SPA_CACHE_TTL_MS = 3 * 60 * 1000;    // During SPA navigation: reuse cache up to 3 min
  const MAX_CONCURRENCY = 3;                 // Max simultaneous POST calls to get_tasks

  let activeScanPromise = null;
  let lastData = null;
  const listeners = new Set();

  function getCsrfToken() {
    const meta = document.querySelector('meta[name="csrf-token"]');
    return meta ? meta.getAttribute('content') || '' : '';
  }

  function getXsrfCookie() {
    try {
      const m = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/);
      return m ? decodeURIComponent(m[1]) : '';
    } catch (e) {
      return '';
    }
  }

  function isAppAuthenticatedContext() {
    if (!location.pathname.startsWith('/app')) return false;
    if (location.pathname.startsWith('/app/login')) return false;
    if (document.querySelector('.lm-login')) return false;
    return true;
  }

  function getNavigationType() {
    try {
      const nav = performance.getEntriesByType && performance.getEntriesByType('navigation');
      if (nav && nav[0] && nav[0].type) {
        return nav[0].type;
      }
    } catch (e) {}
    return 'navigate';
  }

  async function apiPost(repo, action, data = {}) {
    const url = `/lm-vendor/repositories/${repo}/${action}`;
    const headers = {
      'Content-Type': 'application/json;charset=UTF-8',
      'Accept': 'application/json, text/plain, */*',
      'X-Requested-With': 'XMLHttpRequest'
    };
    const csrf = getCsrfToken();
    const xsrf = getXsrfCookie();
    if (csrf) headers['X-CSRF-TOKEN'] = csrf;
    if (xsrf) headers['X-XSRF-TOKEN'] = xsrf;

    const resp = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify(data || {})
    });

    if (resp.status === 401 || resp.status === 403 || resp.status === 419) {
      const err = new Error(`Auth error ${resp.status}`);
      err.isAuthError = true;
      throw err;
    }
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} for ${repo}/${action}`);
    }
    return resp.json();
  }

  async function apiGet(url) {
    const headers = {
      'Accept': 'application/json, text/plain, */*',
      'X-Requested-With': 'XMLHttpRequest'
    };
    const csrf = getCsrfToken();
    if (csrf) headers['X-CSRF-TOKEN'] = csrf;

    const resp = await fetch(url, {
      method: 'GET',
      credentials: 'same-origin',
      headers
    });
    if (resp.status === 401 || resp.status === 403 || resp.status === 419) {
      const err = new Error(`Auth error ${resp.status}`);
      err.isAuthError = true;
      throw err;
    }
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} for ${url}`);
    }
    return resp.json();
  }

  async function getCurrentUser() {
    try {
      const raw = sessionStorage.getItem(USER_CACHE_SS);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.id) return parsed;
      }
    } catch (e) {}

    try {
      const user = await apiGet('/app/profile/user');
      if (user && user.id) {
        try {
          sessionStorage.setItem(USER_CACHE_SS, JSON.stringify({ id: user.id, name: user.name || '' }));
        } catch (e) {}
        return { id: user.id, name: user.name || '' };
      }
    } catch (e) {
      return null;
    }
    return null;
  }

  function storageGet(defaults) {
    return new Promise((resolve) => {
      try {
        if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
          chrome.storage.local.get(defaults, (res) => {
            if (chrome.runtime && chrome.runtime.lastError) {
              resolve(defaults);
            } else {
              resolve(res || defaults);
            }
          });
          return;
        }
      } catch (e) {}
      resolve(defaults);
    });
  }

  function storageSet(obj) {
    return new Promise((resolve) => {
      try {
        if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
          chrome.storage.local.set(obj, () => {
            void (chrome.runtime && chrome.runtime.lastError);
            resolve();
          });
          return;
        }
      } catch (e) {}
      resolve();
    });
  }

  // Concurrency-limited parallel runner
  async function runPool(items, concurrency, worker) {
    const results = new Array(items.length);
    let idx = 0;

    async function next() {
      while (idx < items.length) {
        const cur = idx++;
        try {
          results[cur] = await worker(items[cur], cur);
        } catch (e) {
          results[cur] = null;
        }
      }
    }

    const workers = [];
    const count = Math.min(concurrency, items.length);
    for (let i = 0; i < count; i++) {
      workers.push(next());
    }
    await Promise.all(workers);
    return results;
  }

  // Parse ISO / MySQL datetime to local Date safely
  function parseForlabsDate(val) {
    if (!val) return null;
    if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
    const str = String(val).trim();
    if (!str) return null;
    // Handle "YYYY-MM-DD HH:mm:ss"
    const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(str)
      ? str.replace(' ', 'T')
      : str;
    const d = new Date(normalized);
    return isNaN(d.getTime()) ? null : d;
  }

  // Format Date as local YYYY-MM-DD and DD.MM.YYYY
  function formatLocalYmd(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function formatLocalRu(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${d}.${m}.${y}`;
  }

  // Whole calendar day difference between local today (00:00) and deadline's local date (00:00)
  function getCalendarDaysLeft(deadlineDate) {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const targetStart = new Date(deadlineDate.getFullYear(), deadlineDate.getMonth(), deadlineDate.getDate());
    return Math.round((targetStart.getTime() - todayStart.getTime()) / (24 * 60 * 60 * 1000));
  }

  function getStatusLabel(task, assignment) {
    if (assignment) {
      switch (assignment.status) {
        case 2: return 'На проверке';
        case 3: return 'Принято';
        case 4: return 'Отклонено';
        case 5: return 'Закрыто';
        case 6: return 'Получен ответ';
        case 7: return 'Требуется устный ответ';
        default: break;
      }
    }
    switch (task.pivot_status) {
      case 1: return 'В очереди';
      case 2: return 'Текущее';
      case 3: return 'Долг';
      case 4: return 'Отключено';
      default: return 'Активно';
    }
  }

  function isTaskCompletedOrSubmitted(task, assignment) {
    if (task.pivot_status === 4) return true; // Отключено
    if (!assignment) return false;
    // 2 = На проверке, 3 = Принято, 5 = Закрыто
    return assignment.status === 2 || assignment.status === 3 || assignment.status === 5;
  }

  function isTaskAcceptedOrClosed(task, assignment) {
    if (task.pivot_status === 4) return true;
    if (!assignment) return false;
    return assignment.status === 3 || assignment.status === 5;
  }

  // Deterministic fast hash (FNV-1a 64-bit style hex) for schedule change detection
  function computeHash(str) {
    let h1 = 0xdeadbeef ^ str.length;
    let h2 = 0x41c6ce57 ^ str.length;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
  }

  // Compute canonical signature of server schedule entries
  function computeScheduleSignature(entries) {
    if (!Array.isArray(entries)) return 'empty';
    const normalized = entries
      .map((e) => [
        e.day ?? '',
        e.position ?? '',
        e.type ?? '',
        e.subgroup ?? '',
        e.study_id ?? '',
        (e.study_name || '').trim(),
        (e.lecturer_name || '').trim(),
        (e.room_name || '').trim()
      ].join('|'))
      .sort()
      .join('\n');
    return computeHash(normalized);
  }

  function normalizeSubjectName(name) {
    return String(name || '')
      .replace(/^\[\d+\]\s*/, '')
      .replace(/^\d{4,6}\s+/, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  // Retrieve schedule from server with lightweight short-term cache per stream_id
  const scheduleCache = new Map();
  async function fetchSchedule(streamId = 0, force = false) {
    const id = Number(streamId) || 0;
    const cached = scheduleCache.get(id);
    if (!force && cached && Date.now() - cached.ts < 20000) {
      return cached.data;
    }
    const data = await apiPost('sched', 'get_schedule', { stream_id: id });
    const sig = computeScheduleSignature(data?.entries || []);
    const wrapped = { ...data, signature: sig, streamId: id };
    scheduleCache.set(id, { ts: Date.now(), data: wrapped });
    return wrapped;
  }

  /**
   * Core optimized scanner for all studies, tasks, deadlines, and teacher replies.
   * Minimizes server requests by:
   *  - Filtering to active streams & current/active studies with tasks_count > 0
   *  - Concurrency limit of 3
   *  - Zero get_comments calls unless an assignment's reply signature genuinely changed
   *  - Respecting cooldown/TTL cache across SPA views and tabs
   */
  async function scanAll(options = {}) {
    const {
      force = false,
      checkComments = true,
      includeAllSemesters = false
    } = options;

    if (!isAppAuthenticatedContext()) {
      return null;
    }

    if (activeScanPromise && !force) {
      return activeScanPromise;
    }

    const stored = await storageGet({
      [CACHE_KEY]: null,
      [SNAPSHOT_KEY]: null,
      [READ_NOTIFS_KEY]: {}
    });

    const cached = stored[CACHE_KEY];
    const navType = getNavigationType();
    const ttl = navType === 'reload'
      ? RELOAD_COOLDOWN_MS
      : (navType === 'navigate' ? NAVIGATE_COOLDOWN_MS : SPA_CACHE_TTL_MS);

    if (!force && !includeAllSemesters && cached && cached.ts && (Date.now() - cached.ts < ttl)) {
      lastData = applyReadFilter(cached, stored[READ_NOTIFS_KEY] || {});
      notifyListeners(lastData);
      return lastData;
    }

    const run = async () => {
      try {
        const user = await getCurrentUser();
        const userId = user ? user.id : null;

        const streamsRes = await apiPost('learning', 'get_streams', {});
        const streams = Array.isArray(streamsRes?.streams) ? streamsRes.streams : [];
        if (!streams.length) {
          const empty = {
            ts: Date.now(),
            userId,
            streams: [],
            studies: [],
            allDeadlines: [],
            upcomingDeadlines: [],
            teacherMessages: []
          };
          lastData = empty;
          await storageSet({ [CACHE_KEY]: empty });
          notifyListeners(empty);
          return empty;
        }

        // Only scan active streams (status === 1), fallback to first stream if none marked 1
        const activeStreams = streams.filter((s) => s.status === 1);
        const targetStreams = activeStreams.length ? activeStreams : [streams[0]];

        const studyTasksTargets = [];
        const allStudiesList = [];

        for (const stream of targetStreams) {
          const studiesRes = await apiPost('learning', 'get_studies', { stream_id: stream.id });
          const studies = Array.isArray(studiesRes?.studies) ? studiesRes.studies : [];

          // Find current semester (highest semester code or stream.semester)
          const currentSemCode = stream.semester || Math.max(...studies.map((s) => s.semester || 0), 0);

          for (const st of studies) {
            const enriched = {
              id: st.id,
              streamId: stream.id,
              streamCode: stream.code || '',
              verboseName: st.verbose_name || '',
              shortName: st.short_name || '',
              semester: st.semester || 0,
              currYear: st.curr_year || 0,
              currSem: st.curr_sem || 0,
              tasksCount: Number(st.tasks_count || 0),
              isCurrentSemester: !currentSemCode || st.semester === currentSemCode
            };
            allStudiesList.push(enriched);

            // Only fetch tasks for studies that actually HAVE tasks
            // Unless includeAllSemesters is true, focus on current semester to avoid unnecessary server load
            const shouldScan = enriched.tasksCount > 0 && (includeAllSemesters || enriched.isCurrentSemester);
            if (shouldScan) {
              studyTasksTargets.push(enriched);
            }
          }
        }

        // Fetch tasks for each target study with concurrency = 3
        const studyResults = await runPool(studyTasksTargets, MAX_CONCURRENCY, async (study) => {
          const res = await apiPost('learning', 'get_tasks', {
            stream_id: study.streamId,
            study_id: study.id
          });
          return {
            study,
            tasks: Array.isArray(res?.tasks) ? res.tasks : [],
            assignments: Array.isArray(res?.assignments) ? res.assignments : []
          };
        });

        const prevSnapshot = stored[SNAPSHOT_KEY] || { initialized: false, items: {} };
        const readNotifs = stored[READ_NOTIFS_KEY] || {};
        const nextSnapshot = { initialized: true, items: { ...(prevSnapshot.items || {}) } };

        const allDeadlines = [];
        const upcomingDeadlines = [];
        const teacherMessages = [];
        const commentVerificationQueue = [];

        for (const item of studyResults) {
          if (!item) continue;
          const { study, tasks, assignments } = item;
          const assignByTaskId = new Map();
          for (const a of assignments) {
            assignByTaskId.set(a.task_id, a);
          }

          for (const task of tasks) {
            const assignment = assignByTaskId.get(task.id) || null;
            const taskUrl = `https://bki.forlabs.ru/app/learning/${study.streamId}/studies/${study.id}/tasks/${task.id}`;

            // --- A. Deadlines Analysis ---
            if (task.pivot_end_at) {
              const dlDate = parseForlabsDate(task.pivot_end_at);
              if (dlDate) {
                const daysLeft = getCalendarDaysLeft(dlDate);
                const deadlineObj = {
                  key: `dl_${study.streamId}_${study.id}_${task.id}`,
                  streamId: study.streamId,
                  studyId: study.id,
                  studyName: study.verboseName,
                  studyNameNorm: normalizeSubjectName(study.verboseName),
                  taskId: task.id,
                  taskName: task.name || 'Задание',
                  endAtRaw: task.pivot_end_at,
                  endAtTs: dlDate.getTime(),
                  dateYmd: formatLocalYmd(dlDate),
                  dateRu: formatLocalRu(dlDate),
                  daysLeft,
                  cost: task.pivot_cost || 0,
                  statusLabel: getStatusLabel(task, assignment),
                  completed: isTaskCompletedOrSubmitted(task, assignment),
                  accepted: isTaskAcceptedOrClosed(task, assignment),
                  isCurrentSemester: study.isCurrentSemester,
                  url: taskUrl
                };
                allDeadlines.push(deadlineObj);

                // Upcoming deadlines: 0..2 days left (today, 1 day, 2 days) & not completed/submitted
                if (!deadlineObj.completed && daysLeft >= 0 && daysLeft <= 2) {
                  upcomingDeadlines.push(deadlineObj);
                }
              }
            }

            // --- B. Teacher Messages Analysis ---
            if (assignment) {
              const aKey = `${study.id}_${task.id}_${assignment.id}`;
              const curReplyAt = assignment.last_replied_at || '';
              const curCount = Number(assignment.responses_count || 0);
              const curStatus = Number(assignment.status || 0);
              const prev = prevSnapshot.items ? prevSnapshot.items[aKey] : null;

              const sig = `${curCount}|${curReplyAt}|${curStatus}`;
              nextSnapshot.items[aKey] = {
                responses_count: curCount,
                last_replied_at: curReplyAt,
                status: curStatus,
                sig
              };

              // Case 1: Official Forlabs status === 6 ("Получен ответ" — guaranteed teacher reply!)
              // Also status === 4 ("Отклонено") or 7 ("Требуется устный ответ") if newly changed with replies
              if (curStatus === 6 && curCount > 0) {
                const notifSig = `${curCount}|${curReplyAt}`;
                if (readNotifs[aKey] !== notifSig) {
                  teacherMessages.push({
                    id: aKey,
                    notifSig,
                    streamId: study.streamId,
                    studyId: study.id,
                    studyName: study.verboseName,
                    taskId: task.id,
                    taskName: task.name || 'Задание',
                    assignmentId: assignment.id,
                    lastRepliedAt: curReplyAt,
                    responsesCount: curCount,
                    status: curStatus,
                    url: taskUrl
                  });
                }
              } else if (checkComments && prevSnapshot.initialized && prev && curCount > 0) {
                // Case 2: Assignment already existed in snapshot and got NEW messages since last check
                const hasNewMessage =
                  curCount > Number(prev.responses_count || 0) ||
                  (curReplyAt && curReplyAt !== prev.last_replied_at);

                if (hasNewMessage) {
                  const notifSig = `${curCount}|${curReplyAt}`;
                  if (readNotifs[aKey] !== notifSig) {
                    commentVerificationQueue.push({
                      aKey,
                      notifSig,
                      study,
                      task,
                      assignment,
                      taskUrl
                    });
                  }
                }
              } else if (checkComments && !prevSnapshot.initialized && curCount > 0 && (curStatus === 4 || curStatus === 7)) {
                // First run edge case: rejected or oral reply requested — verify last author
                const notifSig = `${curCount}|${curReplyAt}`;
                if (readNotifs[aKey] !== notifSig) {
                  commentVerificationQueue.push({
                    aKey,
                    notifSig,
                    study,
                    task,
                    assignment,
                    taskUrl
                  });
                }
              }
            }
          }
        }

        // Targeted verification ONLY for the tiny subset of assignments that genuinely changed
        if (commentVerificationQueue.length > 0 && userId) {
          const toCheck = commentVerificationQueue.slice(0, 8); // Hard cap to guarantee low server load
          await runPool(toCheck, 2, async (entry) => {
            const commentsRes = await apiPost('assignments', 'get_comments', {
              study_id: entry.study.id,
              task_id: entry.task.id,
              assignment_id: entry.assignment.id
            });
            const comments = Array.isArray(commentsRes?.comments) ? commentsRes.comments : [];
            if (!comments.length) return;

            const lastMsg = comments[comments.length - 1];
            const authorId = lastMsg?.user_id || lastMsg?.user?.id;
            if (authorId && Number(authorId) !== Number(userId)) {
              teacherMessages.push({
                id: entry.aKey,
                notifSig: entry.notifSig,
                streamId: entry.study.streamId,
                studyId: entry.study.id,
                studyName: entry.study.verboseName,
                taskId: entry.task.id,
                taskName: entry.task.name || 'Задание',
                assignmentId: entry.assignment.id,
                lastRepliedAt: lastMsg.created_at || entry.assignment.last_replied_at || '',
                responsesCount: entry.assignment.responses_count || comments.length,
                status: entry.assignment.status,
                authorName: lastMsg?.user?.name || '',
                preview: (lastMsg?.message || '').slice(0, 120),
                url: entry.taskUrl
              });
            }
          });
        }

        // Sort upcoming deadlines (soonest first) and teacher messages (newest first)
        upcomingDeadlines.sort((a, b) => a.endAtTs - b.endAtTs);
        allDeadlines.sort((a, b) => a.endAtTs - b.endAtTs);
        teacherMessages.sort((a, b) => String(b.lastRepliedAt || '').localeCompare(String(a.lastRepliedAt || '')));

        const result = {
          ts: Date.now(),
          userId,
          streams: targetStreams,
          studies: allStudiesList,
          allDeadlines,
          upcomingDeadlines,
          teacherMessages
        };

        lastData = result;
        await storageSet({
          [CACHE_KEY]: result,
          [SNAPSHOT_KEY]: nextSnapshot
        });

        notifyListeners(result);
        return result;
      } catch (err) {
        if (!err || !err.isAuthError) {
          console.warn('[Forlabs Helper API] Scan warning:', err);
        }
        return lastData || cached || null;
      } finally {
        activeScanPromise = null;
      }
    };

    activeScanPromise = run();
    return activeScanPromise;
  }

  function applyReadFilter(data, readMap) {
    if (!data) return data;
    const filteredMessages = (data.teacherMessages || []).filter((m) => readMap[m.id] !== m.notifSig);
    return {
      ...data,
      teacherMessages: filteredMessages
    };
  }

  async function markTeacherMessageRead(msgId, notifSig) {
    const stored = await storageGet({ [READ_NOTIFS_KEY]: {}, [CACHE_KEY]: null });
    const readMap = { ...(stored[READ_NOTIFS_KEY] || {}) };
    readMap[msgId] = notifSig || 'read';
    await storageSet({ [READ_NOTIFS_KEY]: readMap });

    if (lastData) {
      lastData = applyReadFilter(lastData, readMap);
      if (stored[CACHE_KEY]) {
        await storageSet({ [CACHE_KEY]: applyReadFilter(stored[CACHE_KEY], readMap) });
      }
      notifyListeners(lastData);
    }
  }

  async function markTaskChatOpened(studyId, taskId) {
    if (!studyId || !taskId) return;
    const stored = await storageGet({ [READ_NOTIFS_KEY]: {}, [CACHE_KEY]: null });
    const data = lastData || stored[CACHE_KEY];
    if (!data || !Array.isArray(data.teacherMessages)) return;

    const matching = data.teacherMessages.filter(
      (m) => String(m.studyId) === String(studyId) && String(m.taskId) === String(taskId)
    );
    if (!matching.length) return;

    const readMap = { ...(stored[READ_NOTIFS_KEY] || {}) };
    for (const m of matching) {
      readMap[m.id] = m.notifSig;
    }
    await storageSet({ [READ_NOTIFS_KEY]: readMap });

    if (lastData) {
      lastData = applyReadFilter(lastData, readMap);
    }
    if (stored[CACHE_KEY]) {
      await storageSet({ [CACHE_KEY]: applyReadFilter(stored[CACHE_KEY], readMap) });
    }
    notifyListeners(lastData);
  }

  async function markAllTeacherMessagesRead() {
    const stored = await storageGet({ [READ_NOTIFS_KEY]: {}, [CACHE_KEY]: null });
    const data = lastData || stored[CACHE_KEY];
    if (!data) return;

    const readMap = { ...(stored[READ_NOTIFS_KEY] || {}) };
    for (const m of (data.teacherMessages || [])) {
      readMap[m.id] = m.notifSig;
    }
    await storageSet({ [READ_NOTIFS_KEY]: readMap });

    lastData = applyReadFilter(data, readMap);
    await storageSet({ [CACHE_KEY]: lastData });
    notifyListeners(lastData);
  }

  function onUpdate(cb) {
    if (typeof cb === 'function') {
      listeners.add(cb);
      if (lastData) {
        try { cb(lastData); } catch (e) {}
      }
    }
    return () => listeners.delete(cb);
  }

  function notifyListeners(data) {
    for (const cb of listeners) {
      try { cb(data); } catch (e) {}
    }
  }

  function getCachedData() {
    return lastData;
  }

  window.ForlabsAPI = {
    apiPost,
    apiGet,
    getCurrentUser,
    fetchSchedule,
    scanAll,
    getCachedData,
    onUpdate,
    markTeacherMessageRead,
    markTaskChatOpened,
    markAllTeacherMessagesRead,
    computeHash,
    computeScheduleSignature,
    normalizeSubjectName,
    parseForlabsDate,
    formatLocalYmd,
    formatLocalRu,
    getCalendarDaysLeft,
    isAppAuthenticatedContext,
    storageGet,
    storageSet
  };
})();
