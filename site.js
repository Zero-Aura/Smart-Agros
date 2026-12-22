(() => {
  const languageKey = "smartagros-language";
  let language = "en";
  let accountName = null;
  try {
    language = localStorage.getItem(languageKey) === "ne" ? "ne" : "en";
  } catch {}
  let csrfToken = null;
  const languageButton = document.querySelector("[data-language]");

  function applyLanguage(next) {
    language = next === "ne" ? "ne" : "en";
    document.documentElement.lang = language;
    document.querySelectorAll("[data-en][data-ne]").forEach(element => {
      const value = element.dataset[language];
      if (value !== undefined) element.textContent = value;
    });
    document.querySelectorAll("[data-placeholder-en][data-placeholder-ne]").forEach(element => {
      element.placeholder = element.dataset[`placeholder${language === "ne" ? "Ne" : "En"}`];
    });
    document.querySelectorAll("[data-aria-en][data-aria-ne]").forEach(element => {
      element.setAttribute("aria-label", element.dataset[language === "ne" ? "ariaNe" : "ariaEn"]);
    });
    const accountLink = document.querySelector("[data-account-link]");
    if (accountLink && accountName) accountLink.textContent = accountName;
    if (languageButton) {
      languageButton.textContent = language === "ne" ? "English" : "नेपाली";
      languageButton.setAttribute("aria-label", language === "ne" ? "Switch to English" : "नेपालीमा बदल्नुहोस्");
    }
    try { localStorage.setItem(languageKey, language); } catch {}
    document.dispatchEvent(new CustomEvent("smartagros:language", { detail: { language } }));
  }

  async function api(path, options = {}) {
    const method = (options.method || "GET").toUpperCase();
    const headers = new Headers(options.headers || {});
    if (options.body !== undefined && typeof options.body !== "string") {
      headers.set("Content-Type", "application/json");
      options = { ...options, body: JSON.stringify(options.body) };
    }
    if (!["GET", "HEAD", "OPTIONS"].includes(method) && csrfToken) {
      headers.set("X-CSRF-Token", csrfToken);
    }
    const response = await fetch(path, { ...options, method, headers, credentials: "same-origin" });
    let data;
    try { data = await response.json(); } catch { data = {}; }
    if (!response.ok) {
      const error = new Error(data.error || `Request failed (${response.status}).`);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  async function refreshAccount() {
    const link = document.querySelector("[data-account-link]");
    try {
      const response = await fetch("/api/auth/me", { credentials: "same-origin" });
      if (!response.ok) throw new Error("Signed out");
      const data = await response.json();
      if (!data.user) {
        csrfToken = null;
        if (link) {
          link.href = "login.html";
          link.dataset.en = "Sign in";
          link.dataset.ne = "लगइन";
          link.textContent = language === "ne" ? link.dataset.ne : link.dataset.en;
        }
        return null;
      }
      csrfToken = data.csrfToken;
      accountName = data.user.displayName || data.user.username;
      if (link) {
        link.textContent = accountName;
        link.href = "login.html";
        link.setAttribute("aria-label", `Account for ${data.user.displayName || data.user.username}`);
      }
      return data.user;
    } catch {
      csrfToken = null;
      accountName = null;
      if (link) {
        link.href = "login.html";
        link.dataset.en = "Sign in";
        link.dataset.ne = "लगइन";
        link.textContent = language === "ne" ? link.dataset.ne : link.dataset.en;
      }
      return null;
    }
  }

  function setNotice(element, message, kind = "") {
    if (!element) return;
    element.textContent = message;
    if (kind) element.dataset.kind = kind;
    else delete element.dataset.kind;
  }

  function validateNepalCoordinates(lat, lon) {
    return Number.isFinite(lat) && Number.isFinite(lon)
      && lat >= 26.3 && lat <= 30.5 && lon >= 80 && lon <= 88.25;
  }

  function initLocationForm() {
    const latInput = document.getElementById("latitude");
    const lonInput = document.getElementById("longitude");
    if (!latInput || !lonInput) return;
    try {
      const saved = JSON.parse(sessionStorage.getItem("smartagros:lastLocation") || "null");
      if (validateNepalCoordinates(saved?.latitude, saved?.longitude)) {
        latInput.value = saved.latitude;
        lonInput.value = saved.longitude;
      }
    } catch {}
    const savePoint = (latitude, longitude, placeName = "") => {
      if (!validateNepalCoordinates(latitude, longitude)) {
        throw new Error("Choose a location inside Nepal.");
      }
      latInput.value = Number(latitude).toFixed(4);
      lonInput.value = Number(longitude).toFixed(4);
      try { sessionStorage.setItem("smartagros:lastLocation", JSON.stringify({ latitude, longitude, placeName })); } catch {}
      document.dispatchEvent(new CustomEvent("smartagros:location", {
        detail: { latitude: Number(latitude), longitude: Number(longitude), placeName },
      }));
    };
    document.querySelector("[data-use-gps]")?.addEventListener("click", () => {
      const status = document.querySelector("[data-location-status]");
      if (!navigator.geolocation) {
        setNotice(status, language === "ne" ? "यो ब्राउजरमा GPS उपलब्ध छैन।" : "Location is not available in this browser.", "warning");
        return;
      }
      navigator.geolocation.getCurrentPosition(
        position => {
          try {
            savePoint(position.coords.latitude, position.coords.longitude);
            setNotice(status, language === "ne" ? "स्थान राखियो।" : "Location selected.", "success");
          } catch (error) { setNotice(status, error.message, "warning"); }
        },
        () => setNotice(status, language === "ne" ? "स्थान अनुमति वा GPS उपलब्ध भएन।" : "Location permission or GPS is unavailable.", "warning"),
        { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 },
      );
    });
    document.querySelector("[data-place-search]")?.addEventListener("click", async () => {
      const query = document.querySelector("[data-place-query]")?.value.trim();
      const results = document.querySelector("[data-place-results]");
      const status = document.querySelector("[data-location-status]");
      if (!query) return setNotice(status, language === "ne" ? "पहिले ठाउँको नाम लेख्नुहोस्।" : "Enter a place name first.", "warning");
      const button = document.querySelector("[data-place-search]");
      button.disabled = true;
      setNotice(status, language === "ne" ? "स्थान खोज्दै…" : "Searching for the place…");
      try {
        const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
        url.search = new URLSearchParams({ name: query, count: "6", countryCode: "NP", language: language === "ne" ? "ne" : "en", format: "json" });
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Place search failed (${response.status}).`);
        const data = await response.json();
        const matches = (data.results || []).filter(place => validateNepalCoordinates(place.latitude, place.longitude));
        results.replaceChildren();
        if (!matches.length) {
          setNotice(status, language === "ne" ? "ठाउँ भेटिएन। निर्देशाङ्क वा GPS प्रयोग गर्नुहोस्।" : "Place not found. Try coordinates or GPS.", "warning");
          return;
        }
        matches.forEach(place => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "button-quiet";
          button.textContent = [place.name, place.admin3, place.admin2].filter(Boolean).join(", ");
          button.addEventListener("click", () => {
            savePoint(place.latitude, place.longitude, button.textContent);
            results.replaceChildren();
            setNotice(status, language === "ne" ? "स्थान राखियो।" : "Location selected.", "success");
          });
          results.append(button);
        });
        setNotice(status, language === "ne" ? "आफ्नो स्थान छान्नुहोस्।" : "Choose the matching place.", "success");
      } catch (error) {
        setNotice(status, error.message || (language === "ne" ? "स्थान खोज्न सकिएन।" : "Place search is unavailable."), "warning");
      } finally {
        button.disabled = false;
      }
    });
    document.querySelector("[data-place-query]")?.addEventListener("keydown", event => {
      if (event.key === "Enter") {
        event.preventDefault();
        document.querySelector("[data-place-search]")?.click();
      }
    });
    document.querySelector("[data-save-location]")?.addEventListener("click", () => {
      const status = document.querySelector("[data-location-status]");
      const latitude = Number(latInput.value);
      const longitude = Number(lonInput.value);
      try {
        savePoint(latitude, longitude);
        setNotice(status, language === "ne" ? "स्थान राखियो।" : "Location selected.", "success");
      } catch (error) {
        setNotice(status, error.message, "warning");
      }
    });
  }

  if (languageButton) languageButton.addEventListener("click", () => applyLanguage(language === "en" ? "ne" : "en"));
  applyLanguage(language);
  window.SmartAgros = {
    api,
    applyLanguage,
    getLanguage: () => language,
    refreshAccount,
    setNotice,
    validateNepalCoordinates,
  };
  initLocationForm();
  refreshAccount();
})();
