const QUEUE_KEY = "posterQueue";
const NEXT_ALARM = "facebook-group-poster-next";

function waitForTabComplete(tabId, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error("Halaman pencarian Facebook terlalu lama dimuat."));
    }, timeoutMs);

    const listener = (updatedTabId, changeInfo) => {
      if (updatedTabId === tabId && changeInfo.status === "complete") {
        clearTimeout(timeout);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };

    chrome.tabs.get(tabId).then((tab) => {
      if (tab.status === "complete") {
        clearTimeout(timeout);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    }).catch(() => {});

    chrome.tabs.onUpdated.addListener(listener);
  });
}

async function getQueue() {
  const data = await chrome.storage.local.get({ [QUEUE_KEY]: null });
  return data[QUEUE_KEY];
}

async function saveQueue(queue) {
  await chrome.storage.local.set({ [QUEUE_KEY]: queue });
}

async function stopQueue(statusMessage = "Antrean dihentikan.") {
  await chrome.alarms.clear(NEXT_ALARM);
  const queue = await getQueue();

  if (queue) {
    await saveQueue({
      ...queue,
      active: false,
      statusLabel: "Idle",
      statusMessage
    });
  }
}

async function ensureFacebookTab(queue) {
  const url = queue.groups[queue.index];
  let tab;

  if (queue.tabId) {
    try {
      tab = await chrome.tabs.get(queue.tabId);
    } catch {
      tab = null;
    }
  }

  if (tab?.id) {
    await chrome.tabs.update(tab.id, { url, active: true });
    return tab.id;
  }

  const created = await chrome.tabs.create({ url, active: true });
  return created.id;
}

async function openCurrentGroup() {
  await chrome.alarms.clear(NEXT_ALARM);
  const queue = await getQueue();
  if (!queue?.active) {
    return;
  }

  if (queue.index >= queue.groups.length) {
    await stopQueue("Semua grup dalam antrean sudah selesai.");
    return;
  }

  const tabId = await ensureFacebookTab(queue);
  await saveQueue({
    ...queue,
    tabId,
    nextAt: null,
    statusLabel: "Membuka grup",
    statusMessage: "Menunggu halaman Facebook selesai dimuat."
  });
}

async function prepareComposer(tabId) {
  const queue = await getQueue();
  if (!queue?.active || queue.tabId !== tabId) {
    return;
  }

  try {
    const response = await chrome.tabs.sendMessage(tabId, {
      type: "PREPARE_POST",
      payload: {
        message: queue.message,
        images: queue.images || [],
        index: queue.index,
        total: queue.groups.length
      }
    });

    if (response?.skipped) {
      return;
    }

    await saveQueue({
      ...queue,
      statusLabel: response?.filled ? "Siap diperiksa" : "Perlu tindakan",
      statusMessage: response?.message || "Periksa halaman Facebook."
    });
  } catch {
    await saveQueue({
      ...queue,
      statusLabel: "Perlu tindakan",
      statusMessage: "Content script belum tersedia. Muat ulang tab Facebook lalu coba lagi."
    });
  }
}

async function advanceQueue({ removeCurrent = false } = {}) {
  const queue = await getQueue();
  if (!queue?.active) {
    return;
  }

  const groups = [...queue.groups];
  let nextIndex;

  if (removeCurrent) {
    groups.splice(queue.index, 1);
    nextIndex = queue.index;
  } else {
    nextIndex = queue.index + 1;
  }

  if (nextIndex >= groups.length) {
    await saveQueue({
      ...queue,
      groups,
      index: Math.min(nextIndex, Math.max(groups.length - 1, 0))
    });
    await stopQueue("Semua grup dalam antrean sudah selesai.");
    return;
  }

  const delaySeconds = Math.max(queue.delaySeconds, 5);
  const nextAt = Date.now() + delaySeconds * 1000;

  await saveQueue({
    ...queue,
    groups,
    index: nextIndex,
    nextAt,
    statusLabel: "Menunggu jeda",
    statusMessage: `Grup berikutnya dibuka dalam ${queue.delaySeconds} detik.`
  });

  // Chrome alarms are not reliable below 30 seconds. For short waits the
  // content-script countdown opens the next group; this alarm is a fallback.
  await chrome.alarms.create(NEXT_ALARM, {
    when: Date.now() + Math.max(delaySeconds, 30) * 1000
  });

  return {
    delaySeconds,
    nextAt,
    nextIndex,
    total: groups.length
  };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    if (message.type === "START_QUEUE") {
      const payload = message.payload || {};
      const queue = {
        active: true,
        groups: payload.groups,
        message: payload.message,
        images: payload.images || [],
        delaySeconds: payload.delaySeconds,
        index: payload.startIndex || 0,
        tabId: null,
        statusLabel: "Memulai",
        statusMessage: "Menyiapkan tab Facebook."
      };

      await chrome.alarms.clear(NEXT_ALARM);
      await saveQueue(queue);
      await openCurrentGroup();
      sendResponse({ ok: true });
      return;
    }

    if (message.type === "SEARCH_GROUPS") {
      const keyword = String(message.payload?.keyword || "").trim();
      const limit = Math.min(100, Math.max(1, Number(message.payload?.limit) || 20));

      if (keyword.length < 2) {
        sendResponse({ ok: false, error: "Kata kunci pencarian tidak valid." });
        return;
      }

      const searchUrl = `https://www.facebook.com/search/groups/?q=${encodeURIComponent(keyword)}`;
      const searchTab = await chrome.tabs.create({ url: searchUrl, active: true });
      await waitForTabComplete(searchTab.id);

      const result = await chrome.tabs.sendMessage(searchTab.id, {
        type: "COLLECT_GROUP_LINKS",
        payload: { limit }
      });

      if (result?.error) {
        throw new Error(result.error);
      }

      sendResponse({
        ok: true,
        groups: result?.groups || []
      });
      return;
    }

    if (message.type === "STOP_QUEUE") {
      await stopQueue();
      sendResponse({ ok: true });
      return;
    }

    if (message.type === "QUEUE_NEXT") {
      const queue = await getQueue();
      if (!queue?.active || sender.tab?.id !== queue.tabId) {
        sendResponse({ ok: false, error: "Antrean tidak aktif pada tab ini." });
        return;
      }

      const schedule = await advanceQueue({ removeCurrent: true });
      sendResponse({ ok: true, schedule });
      return;
    }

    if (message.type === "SKIP_CURRENT") {
      const queue = await getQueue();
      if (!queue?.active || sender.tab?.id !== queue.tabId) {
        sendResponse({ ok: false, error: "Antrean tidak aktif pada tab ini." });
        return;
      }

      const schedule = await advanceQueue({ removeCurrent: true });
      sendResponse({ ok: true, schedule });
      return;
    }

    if (message.type === "OPEN_NEXT_NOW") {
      const queue = await getQueue();
      if (!queue?.active || sender.tab?.id !== queue.tabId) {
        sendResponse({ ok: false, error: "Antrean tidak aktif pada tab ini." });
        return;
      }

      if (queue.nextAt && Date.now() + 250 < queue.nextAt) {
        sendResponse({ ok: false, error: "Jeda belum selesai." });
        return;
      }

      await openCurrentGroup();
      sendResponse({ ok: true });
      return;
    }

    if (message.type === "RETRY_PREPARE" && sender.tab?.id) {
      await prepareComposer(sender.tab.id);
      sendResponse({ ok: true });
      return;
    }

    sendResponse({ ok: false, error: "Pesan tidak dikenal." });
  })().catch((error) => sendResponse({ ok: false, error: error.message }));

  return true;
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "complete") {
    prepareComposer(tabId);
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const queue = await getQueue();
  if (queue?.active && queue.tabId === tabId) {
    await stopQueue("Tab Facebook ditutup; antrean dihentikan.");
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === NEXT_ALARM) {
    openCurrentGroup();
  }
});
