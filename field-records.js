(() => {
  const $ = id => document.getElementById(id);
  const ne = () => document.documentElement.lang === "ne";
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
  const translations = {
    "No saved fields yet. Select a location and save its details.": "अहिलेसम्म खेत सुरक्षित छैन। स्थान छानी विवरण सुरक्षित गर्नुहोस्।",
    "Sign in to see your saved fields.": "सुरक्षित खेत हेर्न लगइन गर्नुहोस्।",
    "Sign in to save and load field records.": "खेतको विवरण सुरक्षित वा हेर्न लगइन गर्नुहोस्।",
    "Choose a JPEG, PNG or WebP image.": "JPEG, PNG वा WebP फोटो छान्नुहोस्।",
    "Field photos must be between 1 byte and 5 MB.": "खेतको फोटो १ बाइटदेखि ५ MB सम्मको हुनुपर्छ।",
    "Could not read the selected photo.": "छानिएको फोटो पढ्न सकिएन।",
    "Selected photo could not be encoded.": "छानिएको फोटोको रूपान्तरण गर्न सकिएन।",
    "Choose a location inside Nepal before saving this field.": "खेत सुरक्षित गर्नुअघि नेपालभित्रको स्थान छान्नुहोस्।",
    "Enter a field area greater than zero, or leave it blank.": "खेतको क्षेत्रफल शून्यभन्दा बढी लेख्नुहोस् वा खाली छोड्नुहोस्।",
    "Sign in to save field information and photos.": "खेतको विवरण र फोटो सुरक्षित गर्न लगइन गर्नुहोस्।",
    "Saving field details…": "खेतको विवरण सुरक्षित हुँदैछ…",
    "Field saved to your account.": "खेत तपाईंको खातामा सुरक्षित भयो।",
    "Field could not be saved.": "खेत सुरक्षित गर्न सकिएन।",
    "Ready to save a new field.": "नयाँ खेत सुरक्षित गर्न तयार।",
    "Photo selected. It will be stored privately with this field.": "फोटो छानियो। यो खेतसँगै निजी रूपमा सुरक्षित हुनेछ।",
    "Saved field deleted.": "सुरक्षित खेत मेटाइयो।",
    "Account status could not be checked.": "खाताको अवस्था जाँच्न सकिएन।",
  };
  let csrfToken = null;
  let editingId = null;
  let selectedPhoto = null;
  let accountUser = null;
  let lastStatus = "";
  let lastState = "";
  let savedFields = [];
  const status = $("field-record-status");

  function setStatus(message, state = "") {
    lastStatus = message;
    lastState = state;
    status.className = state;
    let displayed = ne() ? translations[message] || message : message;
    if (ne() && message.startsWith("Editing saved field “")) {
      displayed = `सुरक्षित खेत “${message.slice(21, -2)}” सम्पादन हुँदैछ।`;
    } else if (ne() && message.startsWith("Signed in as ")) {
      displayed = `लगइन: ${message.slice(13)}`;
    }
    status.textContent = displayed;
  }

  async function api(path, options = {}) {
    const headers = new Headers(options.headers || {});
    if (options.body !== undefined) {
      headers.set("Content-Type", "application/json");
      options.body = JSON.stringify(options.body);
    }
    if (options.method && options.method !== "GET" && csrfToken) {
      headers.set("X-CSRF-Token", csrfToken);
    }
    const response = await fetch(path, { ...options, headers, credentials: "same-origin" });
    let data;
    try { data = await response.json(); } catch { data = {}; }
    if (!response.ok) {
      const error = new Error(data.error || `Request failed (${response.status}).`);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function setLocation(field) {
    $("lat").value = Number(field.latitude).toFixed(4);
    $("lon").value = Number(field.longitude).toFixed(4);
    $("lat").dispatchEvent(new Event("change", { bubbles: true }));
    $("fieldName").value = field.name;
    $("area").value = field.area ?? "";
    $("areaUnit").value = field.areaUnit;
    $("waterAccess").value = field.waterAccess;
    $("irr").checked = ["reliable", "limited"].includes(field.waterAccess);
    $("fieldCondition").value = field.condition;
    $("fieldNotes").value = field.notes || "";
    if ($("crop") && Array.from($("crop").options).some(option => option.value === field.crop)) {
      $("crop").value = field.crop;
      $("crop").dispatchEvent(new Event("change", { bubbles: true }));
    }
    if (field.photoUrl) {
      $("fieldPhotoPreview").src = field.photoUrl;
      $("fieldPhotoPreview").hidden = false;
      $("fieldPhotoPreview").alt = `Photo of ${field.name}`;
    } else {
      $("fieldPhotoPreview").removeAttribute("src");
      $("fieldPhotoPreview").hidden = true;
    }
    editingId = field.id;
    setStatus(`Editing saved field “${field.name}”.`);
  }

  function renderFields(fields) {
    savedFields = fields;
    const box = $("savedFields");
    if (!fields.length) {
      box.className = "empty-state";
      box.textContent = ne() ? translations["No saved fields yet. Select a location and save its details."] : "No saved fields yet. Select a location and save its details.";
      return;
    }
    const waterNames = { reliable: ["Reliable", "भरपर्दो"], limited: ["Limited", "सीमित"], none: ["No irrigation source", "सिँचाइ स्रोत छैन"], unknown: ["Not recorded", "उल्लेख छैन"] };
    const conditionNames = { dry: ["Dry", "सुख्खा"], moist: ["Moist", "ओसिलो"], wet: ["Wet", "भिजेको"], unknown: ["Not checked", "जाँचिएको छैन"] };
    box.className = "field-list";
    box.innerHTML = fields.map(field => `
      <article class="field-row">
        <div>
          <strong>${esc(field.name)}</strong>
          <small>${Number(field.latitude).toFixed(4)}, ${Number(field.longitude).toFixed(4)} · ${esc(waterNames[field.waterAccess]?.[ne() ? 1 : 0] || field.waterAccess)} · ${esc(conditionNames[field.condition]?.[ne() ? 1 : 0] || field.condition)}${field.crop ? ` · ${esc(field.crop)}` : ""}</small>
          ${field.photoUrl ? `<img class="photo-preview" src="${esc(field.photoUrl)}" alt="Field ${esc(field.name)}" loading="lazy">` : ""}
        </div>
        <div class="field-actions"><button type="button" data-load="${esc(field.id)}">${ne() ? "खोल्नुहोस् / सम्पादन" : "Load / edit"}</button><button type="button" data-delete="${esc(field.id)}">${ne() ? "मेटाउनुहोस्" : "Delete"}</button></div>
      </article>`).join("");
    box.querySelectorAll("[data-load]").forEach(button => button.addEventListener("click", () => {
      const selected = fields.find(field => field.id === button.dataset.load);
      if (selected) setLocation(selected);
    }));
    box.querySelectorAll("[data-delete]").forEach(button => button.addEventListener("click", async () => {
      if (!window.confirm(ne()
        ? `सुरक्षित खेत “${fields.find(field => field.id === button.dataset.delete)?.name || ""}” मेटाउने?`
        : `Delete the saved field “${fields.find(field => field.id === button.dataset.delete)?.name || ""}”?`)) return;
      button.disabled = true;
      try {
        await api(`/api/fields/${button.dataset.delete}`, { method: "DELETE" });
        if (editingId === button.dataset.delete) resetForm();
        await refreshFields();
        setStatus("Saved field deleted.", "status-success");
      } catch (error) {
        setStatus(error.message, "status-error");
        button.disabled = false;
      }
    }));
  }

  async function refreshFields() {
    if (!accountUser) {
      $("savedFields").className = "empty-state";
      $("savedFields").innerHTML = `${ne() ? "सुरक्षित खेत हेर्न लगइन गर्नुहोस्।" : "Sign in to see your saved fields."} <a href="login.html?return=field.html">${ne() ? "लगइन" : "Sign in"}</a>`;
      return;
    }
    $("savedFields").className = "loading";
    $("savedFields").textContent = "";
    try {
      const data = await api("/api/fields");
      renderFields(data.fields || []);
    } catch (error) {
      $("savedFields").className = "empty-state";
      $("savedFields").textContent = error.message;
    }
  }

  async function readPhoto(file) {
    if (!file) return null;
    const allowed = new Set(["image/jpeg", "image/png", "image/webp"]);
    if (!allowed.has(file.type)) throw new Error("Choose a JPEG, PNG or WebP image.");
    if (file.size <= 0 || file.size > 5 * 1024 * 1024) throw new Error("Field photos must be between 1 byte and 5 MB.");
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read the selected photo."));
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(file);
    });
    const separator = String(dataUrl).indexOf(",");
    if (separator < 0) throw new Error("Selected photo could not be encoded.");
    return { type: file.type, data: String(dataUrl).slice(separator + 1) };
  }

  function fieldPayload(photo) {
    const latitude = Number($("lat").value), longitude = Number($("lon").value);
    if (!(latitude >= 26.3 && latitude <= 30.5 && longitude >= 80 && longitude <= 88.25)) {
      throw new Error("Choose a location inside Nepal before saving this field.");
    }
    const area = $("area").value.trim();
    if (area && (!Number.isFinite(Number(area)) || Number(area) <= 0)) {
      throw new Error("Enter a field area greater than zero, or leave it blank.");
    }
    const payload = {
      name: $("fieldName").value.trim(),
      latitude,
      longitude,
      area: area || null,
      areaUnit: $("areaUnit").value || "ropani",
      waterAccess: $("waterAccess").value,
      condition: $("fieldCondition").value,
      crop: $("crop")?.value || "",
      notes: $("fieldNotes").value.trim(),
    };
    if (photo) payload.photo = photo;
    return payload;
  }

  async function saveField() {
    if (!accountUser) {
      setStatus("Sign in to save field information and photos.", "status-partial");
      return;
    }
    const button = $("saveField");
    button.disabled = true;
    setStatus("Saving field details…", "status-loading");
    try {
      const photo = selectedPhoto || await readPhoto($("fieldPhoto").files[0]);
      const payload = fieldPayload(photo);
      const url = editingId ? `/api/fields/${editingId}` : "/api/fields";
      const response = await api(url, { method: editingId ? "PUT" : "POST", body: payload });
      editingId = response.field.id;
      selectedPhoto = null;
      $("fieldPhoto").value = "";
      setStatus("Field saved to your account.", "status-success");
      await refreshFields();
    } catch (error) {
      setStatus(error.message || "Field could not be saved.", "status-error");
    } finally { button.disabled = false; }
  }

  function resetForm() {
    editingId = null;
    selectedPhoto = null;
    $("fieldName").value = "";
    $("area").value = "";
    $("waterAccess").value = "unknown";
    $("fieldCondition").value = "unknown";
    $("fieldNotes").value = "";
    $("fieldPhoto").value = "";
    $("fieldPhotoPreview").removeAttribute("src");
    $("fieldPhotoPreview").hidden = true;
    $("irr").checked = false;
    setStatus("Ready to save a new field.");
  }

  $("waterAccess").addEventListener("change", () => {
    $("irr").checked = ["reliable", "limited"].includes($("waterAccess").value);
  });
  $("irr").addEventListener("change", () => {
    if ($("irr").checked && $("waterAccess").value === "none") $("waterAccess").value = "reliable";
    if (!$("irr").checked && $("waterAccess").value === "reliable") $("waterAccess").value = "none";
  });
  $("fieldPhoto").addEventListener("change", async () => {
    selectedPhoto = null;
    const file = $("fieldPhoto").files[0];
    if (!file) return;
    try {
      selectedPhoto = await readPhoto(file);
      $("fieldPhotoPreview").src = URL.createObjectURL(file);
      $("fieldPhotoPreview").hidden = false;
      $("fieldPhotoPreview").alt = `Selected field photo: ${file.name}`;
      setStatus("Photo selected. It will be stored privately with this field.");
    } catch (error) {
      $("fieldPhoto").value = "";
      setStatus(error.message, "status-error");
    }
  });
  $("saveField").addEventListener("click", saveField);
  $("newField").addEventListener("click", resetForm);
  $("refreshFields").addEventListener("click", refreshFields);
  document.addEventListener("smartagros:language", () => {
    setStatus(lastStatus, lastState);
    if (accountUser) renderFields(savedFields);
    else refreshFields();
  });

  fetch("/api/auth/me", { credentials: "same-origin" }).then(async response => {
    if (!response.ok) throw new Error("Account status could not be checked.");
    const data = await response.json();
    if (!data.user) throw new Error("Sign in to save and load field records.");
    csrfToken = data.csrfToken;
    accountUser = data.user;
    setStatus(`Signed in as ${accountUser.displayName || accountUser.username}.`);
    return refreshFields();
  }).catch(error => {
    accountUser = null;
    setStatus(error.message);
    refreshFields();
  });
})();
