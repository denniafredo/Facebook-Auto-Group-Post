const PANEL_ID = "fgp-helper-panel";
let activeShortcutCleanup = null;
let lastPreparedMessage = null;
let lastPreparedComposer = null;

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function normalizeGroupUrl(rawUrl) {
  try {
    const url = new URL(rawUrl, location.origin);
    if (!["www.facebook.com", "web.facebook.com", "facebook.com"].includes(url.hostname)) {
      return null;
    }

    const match = url.pathname.match(/^\/groups\/([^/?#]+)/);
    if (!match || ["feed", "discover", "joins"].includes(match[1].toLowerCase())) {
      return null;
    }

    return `https://www.facebook.com/groups/${match[1]}`;
  } catch {
    return null;
  }
}

function collectVisibleGroupLinks() {
  const groups = [];
  const seen = new Set();

  for (const anchor of document.querySelectorAll('a[href*="/groups/"]')) {
    if (!visible(anchor)) {
      continue;
    }

    const url = normalizeGroupUrl(anchor.href);
    if (url && !seen.has(url)) {
      seen.add(url);
      groups.push(url);
    }
  }

  return groups;
}

async function collectGroupLinks(limit) {
  const found = new Set();
  let unchangedRounds = 0;
  const maxRounds = Math.min(80, Math.max(20, Math.ceil(limit * 0.75)));

  for (let round = 0; round < maxRounds && found.size < limit; round += 1) {
    const before = found.size;
    collectVisibleGroupLinks().forEach((url) => found.add(url));

    unchangedRounds = found.size === before ? unchangedRounds + 1 : 0;
    if (unchangedRounds >= 6) {
      break;
    }

    window.scrollBy({ top: Math.max(window.innerHeight * 1.5, 900), behavior: "auto" });
    await sleep(1000);
  }

  // Capture results rendered after the final scroll before applying the limit.
  collectVisibleGroupLinks().forEach((url) => found.add(url));
  return [...found].slice(0, limit);
}

function setNativeText(element, text) {
  element.focus();

  if (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement) {
    const prototype = element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
    setter?.call(element, text);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }

  if (lastPreparedComposer === element && lastPreparedMessage === text) {
    return;
  }

  const currentText = (element.innerText || element.textContent || "").replace(/\r\n/g, "\n").trim();
  const targetText = text.replace(/\r\n/g, "\n").trim();
  if (currentText === targetText) {
    lastPreparedComposer = element;
    lastPreparedMessage = text;
    return;
  }

  const selection = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(element);
  selection?.removeAllRanges();
  selection?.addRange(range);

  // Use Facebook's native contenteditable input path. This is the most
  // compatible method, although Facebook may flatten line breaks.
  document.execCommand("delete", false);

  const emptyRange = document.createRange();
  emptyRange.selectNodeContents(element);
  emptyRange.collapse(false);
  selection?.removeAllRanges();
  selection?.addRange(emptyRange);

  // document.execCommand("insertText", false, text);
  element.dispatchEvent(new InputEvent("input", {
    bubbles: true,
    inputType: "insertText",
    data: text
  }));

  lastPreparedComposer = element;
  lastPreparedMessage = text;
}

function visible(element) {
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
}

function normalizedText(element) {
  return [
    element.getAttribute("aria-label"),
    element.getAttribute("data-placeholder"),
    element.getAttribute("placeholder"),
    element.getAttribute("aria-placeholder"),
    element.textContent
  ].filter(Boolean).join(" ").trim().toLowerCase();
}

function isCommentField(element) {
  const label = normalizedText(element);
  return /comment|komentar|reply|balas|jawab/.test(label);
}

function findCreatePostDialog() {
  const dialogs = [...document.querySelectorAll('[role="dialog"]')].filter(visible);

  return dialogs.find((dialog) => {
    const label = normalizedText(dialog);
    return /create post|buat postingan|create a public post|posting publik/.test(label);
  }) || null;
}

function findComposer(dialog) {
  if (!dialog) {
    return null;
  }

  const candidates = [
    ...dialog.querySelectorAll('[contenteditable="true"][role="textbox"]'),
    ...dialog.querySelectorAll('textarea[placeholder]')
  ];

  return candidates.find((element) => {
    if (!visible(element) || isCommentField(element)) {
      return false;
    }

    const label = normalizedText(element);
    return /what.*mind|write something|create post|tulis sesuatu|buat postingan|apa yang anda pikirkan|apa yang kamu pikirkan/.test(label);
  }) || candidates.find((element) => visible(element) && !isCommentField(element)) || null;
}

function findComposerLauncher() {
  const candidates = [
    ...document.querySelectorAll('[role="button"]'),
    ...document.querySelectorAll("button")
  ];

  return candidates.find((element) => {
    if (!visible(element)) {
      return false;
    }

    const label = [
      element.getAttribute("aria-label"),
      element.textContent
    ].filter(Boolean).join(" ").trim().toLowerCase();

    const isCreatePost = /write something|create post|buat postingan|tulis sesuatu|apa yang anda pikirkan|apa yang kamu pikirkan/.test(label);
    const isComment = /comment|komentar|reply|balas|jawab/.test(label);
    return isCreatePost && !isComment;
  });
}

async function locateComposer() {
  let dialog = findCreatePostDialog();
  let composer = findComposer(dialog);
  if (composer) {
    return composer;
  }

  const launcher = findComposerLauncher();
  if (!launcher) {
    return null;
  }

  launcher.click();

  for (let attempt = 0; attempt < 20; attempt += 1) {
    await sleep(350);
    dialog = findCreatePostDialog();
    composer = findComposer(dialog);
    if (composer) {
      return composer;
    }
  }

  return null;
}

function dataUrlToFile(image) {
  const [metadata, base64] = image.dataUrl.split(",");
  const mimeMatch = metadata.match(/^data:([^;]+);base64$/);
  if (!mimeMatch || !base64) {
    throw new Error(`Data gambar ${image.name} tidak valid.`);
  }

  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return new File([bytes], image.name, {
    type: image.type || mimeMatch[1],
    lastModified: Date.now()
  });
}

async function findImageInput(dialog) {
  if (!dialog) {
    return null;
  }

  let input = dialog.querySelector('input[type="file"][accept*="image"]');
  if (input) {
    return input;
  }

  const buttons = [
    ...dialog.querySelectorAll("button"),
    ...dialog.querySelectorAll('[role="button"]')
  ];
  const photoButton = buttons.find((button) => {
    const label = normalizedText(button);
    return visible(button) && /photo|foto|image|gambar/.test(label);
  });
  photoButton?.click();

  for (let attempt = 0; attempt < 15; attempt += 1) {
    await sleep(250);
    input = dialog.querySelector('input[type="file"][accept*="image"]');
    if (input) {
      return input;
    }
  }

  return null;
}

async function attachImages(images) {
  if (!images?.length) {
    return { attached: 0 };
  }

  const dialog = findCreatePostDialog();
  const input = await findImageInput(dialog);
  if (!input) {
    throw new Error("Input foto Facebook tidak ditemukan.");
  }

  const transfer = new DataTransfer();
  images.forEach((image) => transfer.items.add(dataUrlToFile(image)));
  input.files = transfer.files;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));

  await sleep(1200);
  return { attached: transfer.files.length };
}

function findPostButton() {
  const dialog = findCreatePostDialog();
  if (!dialog) {
    return null;
  }

  const candidates = [
    ...dialog.querySelectorAll('button'),
    ...dialog.querySelectorAll('[role="button"]')
  ];

  return candidates.find((element) => {
    if (!visible(element)) {
      return false;
    }

    const labels = [
      element.getAttribute("aria-label"),
      element.getAttribute("title"),
      element.innerText,
      element.textContent
    ]
      .filter(Boolean)
      .map((label) => label.replace(/\s+/g, " ").trim().toLowerCase());

    const isPostButton = labels.some((label) =>
      /^(post|posting|publish|publikasikan|kirim)$/.test(label)
    );
    const disabled = element.disabled || element.getAttribute("aria-disabled") === "true";
    return isPostButton && !disabled;
  }) || null;
}

async function waitForPostDialogToClose(timeoutMs = 15000) {
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    if (!findCreatePostDialog()) {
      return true;
    }
    await sleep(300);
  }

  return false;
}

function createPanel({ index, total, state, detail }) {
  activeShortcutCleanup?.();
  activeShortcutCleanup = null;
  document.querySelector(`#${PANEL_ID}`)?.remove();

  const panel = document.createElement("aside");
  panel.id = PANEL_ID;
  panel.style.cssText = [
    "position:fixed",
    "right:18px",
    "bottom:18px",
    "z-index:2147483647",
    "width:320px",
    "padding:16px",
    "border:1px solid #d8e0ec",
    "border-radius:14px",
    "box-shadow:0 16px 40px rgba(20,32,58,.22)",
    "background:#fff",
    "color:#172033",
    "font:13px/1.45 system-ui,-apple-system,Segoe UI,sans-serif"
  ].join(";");

  const title = document.createElement("strong");
  title.textContent = `Facebook Group Poster · ${index + 1}/${total}`;
  title.style.cssText = "display:block;margin-bottom:7px;font-size:14px";

  const description = document.createElement("p");
  description.textContent = detail;
  description.style.cssText = "margin:0 0 12px;color:#667085";

  const actions = document.createElement("div");
  actions.style.cssText = "display:flex;gap:8px;flex-wrap:wrap";

  if (state === "ready") {
    let shortcutReady = false;
    let submitting = false;
    let highlightedPostButton = null;

    const clearPostHighlight = () => {
      if (highlightedPostButton) {
        highlightedPostButton.style.outline = "";
        highlightedPostButton.style.outlineOffset = "";
        highlightedPostButton = null;
      }
    };

    const scheduleNext = async () => {
      const response = await chrome.runtime.sendMessage({ type: "QUEUE_NEXT" });
      if (!response?.ok) {
        throw new Error(response?.error || "Tidak dapat melanjutkan antrean.");
      }

      const schedule = response.schedule;
      if (!schedule) {
        panel.remove();
        return;
      }

      actions.replaceChildren(stop);
      stop.textContent = "Batalkan antrean";
      let openingNext = false;

      const updateNextCountdown = async () => {
        const remaining = Math.max(0, Math.ceil((schedule.nextAt - Date.now()) / 1000));
        description.textContent = remaining > 0
          ? `Posting berhasil. Grup berikutnya dibuka dalam ${remaining} detik.`
          : "Membuka grup berikutnya...";

        if (remaining <= 0 && !openingNext) {
          openingNext = true;
          clearInterval(nextCountdownTimer);
          const openResponse = await chrome.runtime.sendMessage({ type: "OPEN_NEXT_NOW" });
          if (!openResponse?.ok) {
            openingNext = false;
            description.textContent = openResponse?.error || "Gagal membuka grup berikutnya.";
          }
        }
      };

      const nextCountdownTimer = setInterval(updateNextCountdown, 1000);
      updateNextCountdown();
    };

    const submitWithShortcut = async () => {
      if (!shortcutReady || submitting) {
        return;
      }

      const postButton = findPostButton();
      if (!postButton) {
        description.textContent = "Tombol Post belum aktif. Periksa isi composer lalu coba Ctrl+Enter lagi.";
        return;
      }

      submitting = true;
      clearPostHighlight();
      description.textContent = "Mengirim posting dan menunggu konfirmasi Facebook...";
      postButton.click();

      const closed = await waitForPostDialogToClose();
      if (!closed) {
        submitting = false;
        description.textContent = "Dialog belum tertutup. Periksa apakah Facebook menampilkan error.";
        return;
      }

      try {
        activeShortcutCleanup?.();
        activeShortcutCleanup = null;
        await scheduleNext();
      } catch (error) {
        submitting = false;
        description.textContent = error.message;
      }
    };

    const shortcutHandler = (event) => {
      if (event.ctrlKey && event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        submitWithShortcut();
      }
    };

    document.addEventListener("keydown", shortcutHandler, true);
    activeShortcutCleanup = () => {
      document.removeEventListener("keydown", shortcutHandler, true);
      clearPostHighlight();
    };

    let reviewSeconds = 3;
    const updateReviewCountdown = async () => {
      if (reviewSeconds > 0) {
        description.textContent = `Periksa posting selama ${reviewSeconds} detik. Setelah itu tekan Ctrl+Enter untuk Post.`;
        reviewSeconds -= 1;
        return;
      }

      clearInterval(reviewTimer);
      shortcutReady = true;
      const postButton = findPostButton();

      if (postButton) {
        description.textContent = "Auto posting...";
        await submitWithShortcut();
      } else {
        description.textContent = "Tombol Post belum aktif. Periksa composer.";
      }
    };

    const reviewTimer = setInterval(updateReviewCountdown, 1000);
    updateReviewCountdown();

    const next = document.createElement("button");
    next.type = "button";
    next.textContent = "Sudah diposting, lanjut";
    next.style.cssText = "padding:9px 12px;border:0;border-radius:9px;background:#1877f2;color:#fff;font-weight:700;cursor:pointer";
    next.addEventListener("click", async () => {
      next.disabled = true;
      next.textContent = "Menjadwalkan...";
      try {
        activeShortcutCleanup?.();
        activeShortcutCleanup = null;
        clearInterval(reviewTimer);
        await scheduleNext();
      } catch (error) {
        next.disabled = false;
        next.textContent = "Coba lagi";
        description.textContent = error.message;
      }
    });
    actions.append(next);
  } else if (state === "error") {
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "Coba isi lagi";
    retry.style.cssText = "padding:9px 12px;border:1px solid #ccd5e2;border-radius:9px;background:#fff;color:#344054;font-weight:700;cursor:pointer";
    retry.addEventListener("click", async () => {
      retry.disabled = true;
      await chrome.runtime.sendMessage({ type: "RETRY_PREPARE" });
    });
    actions.append(retry);
  }

  const stop = document.createElement("button");
  stop.type = "button";
  stop.textContent = "Hentikan";
  stop.style.cssText = "padding:9px 12px;border:1px solid #f0c5c2;border-radius:9px;background:#fff7f6;color:#b42318;font-weight:700;cursor:pointer";
  stop.addEventListener("click", async () => {
    activeShortcutCleanup?.();
    activeShortcutCleanup = null;
    await chrome.runtime.sendMessage({ type: "STOP_QUEUE" });
    panel.remove();
  });
  actions.append(stop);

  panel.append(title, description, actions);
  document.documentElement.append(panel);
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "COLLECT_GROUP_LINKS") {
    (async () => {
      const limit = Math.min(100, Math.max(1, Number(message.payload?.limit) || 20));
      const groups = await collectGroupLinks(limit);
      sendResponse({ groups });
    })().catch((error) => sendResponse({ groups: [], error: error.message }));

    return true;
  }

  if (message.type !== "PREPARE_POST") {
    return;
  }

  (async () => {
    const { message: postText, images, index, total } = message.payload;
    const composer = await locateComposer();

    if (!composer) {
      const skipResponse = await chrome.runtime.sendMessage({ type: "SKIP_CURRENT" });
      createPanel({
        index,
        total,
        state: "skipping",
        detail: skipResponse?.schedule
          ? `Composer tidak ditemukan. URL dihapus; otomatis lanjut dalam ${skipResponse.schedule.delaySeconds} detik.`
          : "Composer tidak ditemukan. URL dihapus dan antrean selesai."
      });

      if (skipResponse?.schedule) {
        setTimeout(() => {
          chrome.runtime.sendMessage({ type: "OPEN_NEXT_NOW" }).catch(() => { });
        }, skipResponse.schedule.delaySeconds * 1000);
      }

      sendResponse({
        filled: false,
        skipped: true,
        message: "Composer tidak ditemukan; URL dihapus dan dilewati otomatis."
      });
      return;
    }

    if (!composer) {
      createPanel({
        index,
        total,
        state: "error",
        detail: "Composer Facebook tidak ditemukan. Buka dialog Buat postingan lalu klik “Coba isi lagi”."
      });
      sendResponse({
        filled: false,
        message: "Composer tidak ditemukan; buka composer secara manual."
      });
      return;
    }

    setNativeText(composer, postText);
    let imageStatus = "";
    if (images?.length) {
      try {
        const result = await attachImages(images);
        imageStatus = ` ${result.attached} gambar ditambahkan.`;
      } catch (error) {
        imageStatus = ` Gambar gagal: ${error.message}`;
      }
    }
    createPanel({
      index,
      total,
      state: "ready",
      detail: `Pesan sudah disiapkan.${imageStatus} Periksa selama 10 detik, lalu tekan Ctrl+Enter.`
    });
    sendResponse({
      filled: true,
      message: "Composer terisi. Menunggu shortcut Ctrl+Enter."
    });
  })().catch((error) => {
    sendResponse({ filled: false, message: error.message });
  });

  return true;
});
