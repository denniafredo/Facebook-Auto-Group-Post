const elements = {
  campaignName: document.querySelector("#campaignName"),
  groupKeyword: document.querySelector("#groupKeyword"),
  groupSearchLimit: document.querySelector("#groupSearchLimit"),
  groupUrls: document.querySelector("#groupUrls"),
  message: document.querySelector("#message"),
  postImages: document.querySelector("#postImages"),
  imageCount: document.querySelector("#imageCount"),
  imagePreview: document.querySelector("#imagePreview"),
  delaySeconds: document.querySelector("#delaySeconds"),
  startIndex: document.querySelector("#startIndex"),
  groupCount: document.querySelector("#groupCount"),
  characterCount: document.querySelector("#characterCount"),
  feedback: document.querySelector("#feedback"),
  campaignList: document.querySelector("#campaignList"),
  statusPill: document.querySelector("#statusPill"),
  currentIndex: document.querySelector("#currentIndex"),
  totalGroups: document.querySelector("#totalGroups"),
  progressBar: document.querySelector("#progressBar"),
  currentGroup: document.querySelector("#currentGroup"),
  queueMessage: document.querySelector("#queueMessage")
};

let campaigns = [];
let selectedImages = [];

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error(`Gagal membaca ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

function renderImages() {
  elements.imagePreview.replaceChildren();
  const totalBytes = selectedImages.reduce((sum, image) => sum + image.size, 0);
  elements.imageCount.textContent = selectedImages.length
    ? `${selectedImages.length} gambar · ${(totalBytes / 1024 / 1024).toFixed(2)} MB`
    : "Belum ada gambar";

  selectedImages.forEach((image, index) => {
    const card = document.createElement("div");
    card.className = "image-card";

    const preview = document.createElement("img");
    preview.src = image.dataUrl;
    preview.alt = image.name;

    const remove = document.createElement("button");
    remove.type = "button";
    remove.title = `Hapus ${image.name}`;
    remove.textContent = "×";
    remove.addEventListener("click", () => {
      selectedImages.splice(index, 1);
      renderImages();
    });

    card.append(preview, remove);
    elements.imagePreview.append(card);
  });
}

async function selectImages() {
  const files = [...elements.postImages.files];
  elements.postImages.value = "";

  if (!files.length) {
    return;
  }

  if (files.length > 4) {
    setFeedback("Maksimal 4 gambar per antrean.", true);
    return;
  }

  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  if (totalBytes > 6 * 1024 * 1024) {
    setFeedback("Total ukuran gambar melebihi 6 MB.", true);
    return;
  }

  const validTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
  if (files.some((file) => !validTypes.has(file.type))) {
    setFeedback("Gunakan gambar JPEG, PNG, atau WebP.", true);
    return;
  }

  selectedImages = await Promise.all(files.map(async (file) => ({
    name: file.name,
    type: file.type,
    size: file.size,
    dataUrl: await readFileAsDataUrl(file)
  })));
  renderImages();
  setFeedback(`${selectedImages.length} gambar siap digunakan pada antrean.`);
}

function parseGroupUrls(value) {
  const seen = new Set();

  return value
    .split(/\r?\n/)
    .map((url) => url.trim())
    .filter(Boolean)
    .map((url) => {
      try {
        const parsed = new URL(url);
        const validHost = ["www.facebook.com", "web.facebook.com", "facebook.com"].includes(parsed.hostname);
        const groupMatch = parsed.pathname.match(/^\/groups\/([^/]+)/);

        if (!validHost || !groupMatch) {
          return null;
        }

        return `https://www.facebook.com/groups/${groupMatch[1]}`;
      } catch {
        return null;
      }
    })
    .filter((url) => url && !seen.has(url) && seen.add(url));
}

function updateCounters() {
  const urls = parseGroupUrls(elements.groupUrls.value);
  elements.groupCount.textContent = `${urls.length} URL valid`;
  elements.characterCount.textContent = `${elements.message.value.length} karakter`;
  elements.startIndex.max = Math.max(1, urls.length);
}

function setFeedback(message, isError = false) {
  elements.feedback.textContent = message;
  elements.feedback.classList.toggle("error", isError);
}

function collectForm() {
  return {
    id: crypto.randomUUID(),
    name: elements.campaignName.value.trim() || "Draft tanpa nama",
    groups: parseGroupUrls(elements.groupUrls.value),
    message: elements.message.value.trim(),
    delaySeconds: Math.max(5, Number(elements.delaySeconds.value) || 60),
    updatedAt: Date.now()
  };
}

function fillForm(campaign) {
  elements.campaignName.value = campaign.name || "";
  elements.groupUrls.value = (campaign.groups || []).join("\n");
  elements.message.value = campaign.message || "";
  elements.delaySeconds.value = campaign.delaySeconds || 60;
  elements.startIndex.value = 1;
  selectedImages = [];
  renderImages();
  updateCounters();
}

async function loadCampaigns() {
  const data = await chrome.storage.local.get({ campaigns: [] });
  campaigns = data.campaigns;
  renderCampaigns();
}

function renderCampaigns() {
  elements.campaignList.replaceChildren();

  if (!campaigns.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "Belum ada draft tersimpan.";
    elements.campaignList.append(empty);
    return;
  }

  [...campaigns]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .forEach((campaign) => {
      const row = document.createElement("div");
      row.className = "campaign-item";

      const load = document.createElement("button");
      load.type = "button";
      load.innerHTML = `<strong></strong><span></span>`;
      load.querySelector("strong").textContent = campaign.name;
      load.querySelector("span").textContent = `${campaign.groups.length} grup`;
      load.addEventListener("click", () => fillForm(campaign));

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "delete";
      remove.textContent = "Hapus";
      remove.addEventListener("click", async () => {
        campaigns = campaigns.filter((item) => item.id !== campaign.id);
        await chrome.storage.local.set({ campaigns });
        renderCampaigns();
      });

      row.append(load, remove);
      elements.campaignList.append(row);
    });
}

async function saveCampaign() {
  const campaign = collectForm();

  if (!campaign.groups.length || !campaign.message) {
    setFeedback("Isi minimal satu URL grup valid dan pesan posting.", true);
    return;
  }

  const existingIndex = campaigns.findIndex((item) => item.name === campaign.name);
  if (existingIndex >= 0) {
    campaign.id = campaigns[existingIndex].id;
    campaigns[existingIndex] = campaign;
  } else {
    campaigns.push(campaign);
  }

  await chrome.storage.local.set({ campaigns });
  renderCampaigns();
  setFeedback("Draft disimpan lokal.");
}

async function startQueue() {
  const campaign = collectForm();
  const startIndex = Math.max(0, (Number(elements.startIndex.value) || 1) - 1);

  if (!campaign.groups.length) {
    setFeedback("Belum ada URL grup Facebook yang valid.", true);
    return;
  }

  if (!campaign.message) {
    setFeedback("Isi posting masih kosong.", true);
    return;
  }

  if (startIndex >= campaign.groups.length) {
    setFeedback("Urutan mulai melebihi jumlah grup.", true);
    return;
  }

  const response = await chrome.runtime.sendMessage({
    type: "START_QUEUE",
    payload: {
      groups: campaign.groups,
      message: campaign.message,
      delaySeconds: campaign.delaySeconds,
      images: selectedImages,
      startIndex
    }
  });

  setFeedback(response?.ok ? "Antrean dimulai. Tab Facebook akan dibuka." : response?.error || "Gagal memulai.", !response?.ok);
}

async function stopQueue() {
  const response = await chrome.runtime.sendMessage({ type: "STOP_QUEUE" });
  setFeedback(response?.ok ? "Antrean dihentikan." : "Gagal menghentikan antrean.", !response?.ok);
}

async function searchGroups() {
  const keyword = elements.groupKeyword.value.trim();
  const limit = Number(elements.groupSearchLimit.value) || 20;
  const button = document.querySelector("#searchGroups");

  if (keyword.length < 2) {
    setFeedback("Masukkan kata kunci pencarian grup.", true);
    return;
  }

  button.disabled = true;
  button.textContent = "Mencari...";
  setFeedback("Membuka pencarian Facebook dan mengumpulkan URL grup yang terlihat.");

  try {
    const response = await chrome.runtime.sendMessage({
      type: "SEARCH_GROUPS",
      payload: { keyword, limit }
    });

    if (!response?.ok) {
      throw new Error(response?.error || "Pencarian grup gagal.");
    }

    const existing = parseGroupUrls(elements.groupUrls.value);
    const merged = [...new Set([...existing, ...(response.groups || [])])];
    elements.groupUrls.value = merged.join("\n");
    updateCounters();
    setFeedback(`${response.groups.length} grup ditemukan; ${merged.length} URL unik tersimpan di daftar.`);
  } catch (error) {
    setFeedback(error.message, true);
  } finally {
    button.disabled = false;
    button.textContent = "Cari & simpan";
  }
}

function renderQueue(queue) {
  const active = Boolean(queue?.active);
  const total = queue?.groups?.length || 0;
  const current = active ? Math.min((queue.index || 0) + 1, total) : 0;
  const percentage = total ? Math.round((current / total) * 100) : 0;

  elements.statusPill.textContent = active ? queue.statusLabel || "Berjalan" : "Idle";
  elements.statusPill.classList.toggle("running", active);
  elements.currentIndex.textContent = current;
  elements.totalGroups.textContent = total;
  elements.progressBar.style.width = `${percentage}%`;
  elements.currentGroup.textContent = active
    ? queue.groups[queue.index] || "Menyiapkan grup berikutnya..."
    : "Belum ada antrean aktif.";
  elements.queueMessage.textContent = active
    ? queue.statusMessage || "Menunggu halaman Facebook."
    : "";

  if (Array.isArray(queue?.groups)) {
    const remainingUrls = queue.groups.join("\n");
    if (elements.groupUrls.value !== remainingUrls) {
      elements.groupUrls.value = remainingUrls;
      updateCounters();
    }
  }
}

async function refreshQueue() {
  const data = await chrome.storage.local.get({ posterQueue: null });
  renderQueue(data.posterQueue);
}

elements.groupUrls.addEventListener("input", updateCounters);
elements.message.addEventListener("input", updateCounters);
elements.postImages.addEventListener("change", () => {
  selectImages().catch((error) => setFeedback(error.message, true));
});
document.querySelector("#normalizeUrls").addEventListener("click", () => {
  elements.groupUrls.value = parseGroupUrls(elements.groupUrls.value).join("\n");
  updateCounters();
});
document.querySelector("#saveCampaign").addEventListener("click", saveCampaign);
document.querySelector("#startQueue").addEventListener("click", startQueue);
document.querySelector("#stopQueue").addEventListener("click", stopQueue);
document.querySelector("#searchGroups").addEventListener("click", searchGroups);
elements.groupKeyword.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    searchGroups();
  }
});
document.querySelector("#newCampaign").addEventListener("click", () => {
  fillForm({ name: "", groups: [], message: "", delaySeconds: 60 });
  setFeedback("");
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.posterQueue) {
    renderQueue(changes.posterQueue.newValue);
  }
});

Promise.all([loadCampaigns(), refreshQueue()])
  .then(() => {
    updateCounters();
    renderImages();
  })
  .catch((error) => setFeedback(error.message, true));
