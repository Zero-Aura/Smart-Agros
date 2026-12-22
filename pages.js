(() => {
  const $ = selector => document.querySelector(selector);
  const $$ = selector => Array.from(document.querySelectorAll(selector));
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
  const ne = () => window.SmartAgros.getLanguage() === "ne";
  const tr = (english, nepali) => ne() ? nepali : english;
  const number = (value, digits = 1) => value === null || value === undefined || value === ""
    ? "–" : Number.isFinite(Number(value)) ? Number(value).toFixed(digits) : "–";
  const unknown = () => tr("Not reported", "उपलब्ध छैन");
  const tile = (label, value, note = "") => `<div class="data-tile"><span>${esc(label)}</span><b>${esc(value)}</b>${note ? `<small>${esc(note)}</small>` : ""}</div>`;
  const providerError = (error, fallback) => {
    const message = error?.message || "";
    if (!message || error?.status >= 500 || /providers unavailable|failed to fetch|networkerror/i.test(message)) {
      return fallback;
    }
    return message;
  };
  const fieldCache = [];

  async function loadFields() {
    const selects = $$("[data-field-select]");
    if (!selects.length) return;
    const account = await window.SmartAgros.refreshAccount();
    if (!account) {
      selects.forEach(select => {
        select.innerHTML = `<option value="">${esc(tr("Sign in to load saved fields", "लगइन गरी सुरक्षित खेत हेर्नुहोस्"))}</option>`;
      });
      return;
    }
    let fields;
    try {
      fields = (await window.SmartAgros.api("/api/fields")).fields || [];
    } catch (error) {
      selects.forEach(select => {
        select.innerHTML = `<option value="">${esc(tr("Sign in to load saved fields", "लगइन गरी सुरक्षित खेत हेर्नुहोस्"))}</option>`;
      });
      return;
    }
    fieldCache.splice(0, fieldCache.length, ...fields);
    selects.forEach(select => {
      select.innerHTML = `<option value="">${esc(tr("Choose saved field…", "सुरक्षित खेत छान्नुहोस्…"))}</option>` +
        fields.map(field => `<option value="${esc(field.id)}">${esc(field.name)} · ${number(field.latitude, 3)}, ${number(field.longitude, 3)}</option>`).join("");
    });
    document.dispatchEvent(new CustomEvent("smartagros:fields", { detail: { fields } }));
  }

  function selectedField(select) {
    return fieldCache.find(field => field.id === select?.value) || null;
  }

  function applyFieldLocation(field) {
    if (!field) return;
    const lat = $("#latitude"), lon = $("#longitude");
    if (lat && lon) {
      lat.value = Number(field.latitude).toFixed(4);
      lon.value = Number(field.longitude).toFixed(4);
      try {
        sessionStorage.setItem("smartagros:lastLocation", JSON.stringify({
          latitude: field.latitude, longitude: field.longitude, placeName: field.name,
        }));
      } catch {}
    }
  }

  function point() {
    const latitude = Number($("#latitude")?.value);
    const longitude = Number($("#longitude")?.value);
    if (!window.SmartAgros.validateNepalCoordinates(latitude, longitude)) {
      throw new Error(tr("Choose a valid point inside Nepal.", "नेपालभित्रको मान्य स्थान छान्नुहोस्।"));
    }
    return { latitude, longitude };
  }

  async function json(url) {
    return window.SmartAgros.api(url);
  }

  function fieldSelectorChanged(callback) {
    $$("[data-field-select]").forEach(select => select.addEventListener("change", () => {
      const field = selectedField(select);
      if (field) {
        applyFieldLocation(field);
        callback?.(field);
      }
    }));
  }

  function moistureFromForecast(weather) {
    const current = weather?.current, hourly = weather?.hourly;
    if (!current?.time || !Array.isArray(hourly?.time)) return null;
    const index = hourly.time.indexOf(current.time.slice(0, 13) + ":00");
    if (index < 0) return null;
    const shallow = hourly.soil_moisture_3_to_9cm?.[index];
    const deep = hourly.soil_moisture_9_to_27cm?.[index];
    return Number.isFinite(shallow) && Number.isFinite(deep) ? (shallow * 6 + deep * 18) / 24 : null;
  }

  function soilRecord(raw) {
    const parsed = Engine.parseSoil(raw);
    if (parsed) return parsed;
    const ph = Number(raw?.ph);
    if (raw && Number.isFinite(ph) && ph > 2 && ph < 11) {
      return { ph, om: null, soc: null, n: null, p: null, k: null, b: null, zn: null, sand: null, silt: null, clay: null };
    }
    return null;
  }

  function soilTiles(soil, source, moisture) {
    const items = [];
    if (Number.isFinite(soil?.ph)) {
      const cls = Engine.phClass(soil.ph);
      items.push(tile("pH", number(soil.ph), esc(tr(cls, ({
        "Extremely acidic": "अत्यन्त अम्लीय", "Strongly acidic": "धेरै अम्लीय",
        "Moderately acidic": "मध्यम अम्लीय", "Slightly acidic": "अलि अम्लीय",
        "Nearly neutral": "लगभग तटस्थ", Alkaline: "क्षारीय",
      })[cls]))));
    }
    if (Number.isFinite(soil?.n)) items.push(tile(tr("Nitrogen (N)", "नाइट्रोजन (N)"), `${number(soil.n, 2)} %`));
    if (Number.isFinite(soil?.p)) items.push(tile(tr("Phosphorus (P₂O₅)", "फस्फोरस (P₂O₅)"), `${number(soil.p, 1)} kg/ha`));
    if (Number.isFinite(soil?.k)) items.push(tile(tr("Potassium (K₂O)", "पोटास (K₂O)"), `${number(soil.k, 1)} kg/ha`));
    if (Number.isFinite(soil?.om)) items.push(tile(tr("Organic matter", "प्राङ्गारिक पदार्थ"), `${number(soil.om, 2)} %`));
    if (Number.isFinite(soil?.soc)) items.push(tile(tr("Soil organic carbon", "माटोको प्राङ्गारिक कार्बन"), `${number(soil.soc, 1)} g/kg`, tr("Not the same as organic matter", "प्राङ्गारिक पदार्थभन्दा फरक")));
    if (Number.isFinite(soil?.zn)) items.push(tile(tr("Zinc", "जिंक"), `${number(soil.zn, 2)} ppm`));
    if (Number.isFinite(soil?.b)) items.push(tile(tr("Boron", "बोरोन"), `${number(soil.b, 2)} ppm`));
    if (Number.isFinite(soil?.sand) && Number.isFinite(soil?.clay)) {
      const texture = Engine.texture(soil.sand, soil.silt, soil.clay);
      items.push(tile(tr("Texture", "माटोको बनोट"), esc(tr(texture, ({
        Sand: "बालुवा", "Loamy sand": "दोमट बालुवा", "Sandy loam": "बलौटे दोमट",
        Loam: "दोमट", "Silt loam": "सिल्ट दोमट", Silt: "सिल्ट",
        "Sandy clay loam": "बलौटे चिम्टे दोमट", "Clay loam": "चिम्टे दोमट",
        "Silty clay loam": "सिल्टयुक्त चिम्टे दोमट", "Sandy clay": "बलौटे चिम्टे माटो",
        "Silty clay": "सिल्टयुक्त चिम्टे माटो", Clay: "चिम्टे माटो",
      })[texture] || texture)), `${number(soil.sand, 0)}% sand · ${number(soil.silt, 0)}% silt · ${number(soil.clay, 0)}% clay`));
    }
    if (Number.isFinite(moisture)) items.push(tile(tr("Soil moisture", "माटोको चिस्यान"), `${number(moisture * 100, 0)} %`, tr("Open-Meteo model estimate, not a sensor", "Open-Meteo मोडेल अनुमान, सेन्सर मापन होइन")));
    return `<div class="data-grid">${items.join("") || `<div class="empty-state">${esc(tr("No usable mapped soil values were returned.", "प्रयोग गर्न मिल्ने नक्साङ्कित माटोका मान प्राप्त भएनन्।"))}</div>`}</div>`;
  }

  let soilView = null;
  function renderSoilView() {
    if (!soilView) return;
    const { data, weather, error } = soilView;
    const result = $("#soil-result");
    const status = $("#soil-status");
    if (error && !data) {
      result.className = "empty-state";
      result.textContent = providerError(error, tr("Soil data is unavailable from NARC Digital Soil Map and ISRIC SoilGrids for this request. Enter values from a recent soil-test report below if available.", "यस अनुरोधमा NARC डिजिटल माटो नक्सा र ISRIC SoilGrids बाट माटोको तथ्याङ्क उपलब्ध भएन। उपलब्ध भए हालैको माटो जाँच रिपोर्टका मान तल लेख्नुहोस्।"));
      window.SmartAgros.setNotice(status, tr("No soil profile was returned. You can still enter a recent soil-test report below.", "माटोको विवरण प्राप्त भएन। तल हालैको माटो जाँच रिपोर्टका मान हाल्न सक्नुहुन्छ।"), "warning");
      $("#soil-source").textContent = tr("Checked sources: NARC Digital Soil Map · ISRIC SoilGrids.", "जाँच गरिएका स्रोत: NARC डिजिटल माटो नक्सा · ISRIC SoilGrids।");
      return;
    }
    const raw = data?.soil;
    const soil = soilRecord(raw);
    result.className = "";
    if (!soil) {
      result.className = "empty-state";
      result.textContent = tr("The provider response did not contain usable soil measurements.", "स्रोतको जवाफमा प्रयोग गर्न मिल्ने माटो मापन थिएन।");
      window.SmartAgros.setNotice(status, tr("No mapped profile is available at this point.", "यो स्थानमा नक्साङ्कित विवरण उपलब्ध छैन।"), "warning");
      $("#soil-source").textContent = `NARC Digital Soil Map · ISRIC SoilGrids${data?.source ? ` · ${data.source}` : ""}`;
      return;
    }
    const region = [raw?.palika, raw?.district, raw?.province].filter(Boolean).map(esc).join(", ");
    const moisture = moistureFromForecast(weather?.weather);
    result.innerHTML = `${region ? `<p><b>${region}</b></p>` : ""}${soilTiles(soil, data.source, moisture)}`;
    const partial = data.partial || !Number.isFinite(soil.sand);
    window.SmartAgros.setNotice(status,
      partial
        ? tr("Partial soil profile: only returned properties are shown. Missing nutrients are not inferred.", "माटोको विवरण आंशिक छ: प्राप्त भएका गुण मात्र देखाइएका छन्। नभएका पोषक तत्व अनुमान गरिँदैन।")
        : tr("Mapped profile loaded. Values are spatial estimates, not a sample from your field.", "नक्साङ्कित विवरण प्राप्त भयो। यी स्थानगत अनुमान हुन्, तपाईंको खेतको नमुना होइनन्।"),
      partial ? "warning" : "success");
    const period = data.period ? ` · ${data.period}` : "";
    $("#soil-source").textContent = `${data.source || tr("Mapped soil source not identified", "माटोको नक्सा स्रोत पहिचान भएन")}${period} · ${tr("Mapped estimate", "नक्साङ्कित अनुमान")}`;
  }

  async function loadSoil() {
    const status = $("#soil-status");
    const result = $("#soil-result");
    let coordinates;
    try { coordinates = point(); } catch (error) {
      window.SmartAgros.setNotice(status, error.message, "warning");
      return;
    }
    window.SmartAgros.setNotice(status, tr("Requesting mapped soil data…", "माटोको नक्साङ्कित तथ्याङ्क ल्याउँदै…"));
    result.className = "loading";
    result.textContent = "";
    $("#soil-source").textContent = "";
    const query = `lat=${coordinates.latitude}&lon=${coordinates.longitude}`;
    const [soilResult, weatherResult] = await Promise.allSettled([
      json(`/api/soil?${query}`), json(`/api/weather?${query}`),
    ]);
    soilView = {
      data: soilResult.status === "fulfilled" ? soilResult.value : null,
      weather: weatherResult.status === "fulfilled" ? weatherResult.value : null,
      error: soilResult.status === "rejected" ? soilResult.reason : null,
    };
    renderSoilView();
    if (weatherResult.status === "rejected" && soilView.data) {
      $("#soil-source").textContent += ` · ${tr("Soil-moisture estimate unavailable", "माटोको चिस्यान अनुमान उपलब्ध छैन")}`;
    }
  }

  function renderManualSoil() {
    const result = $("#manual-result");
    if (!result) return;
    const names = [
      ["ph", tr("pH", "pH"), "", 2, 11],
      ["n", tr("Nitrogen (N)", "नाइट्रोजन (N)"), "%", 0, Infinity],
      ["p", tr("Phosphorus (P₂O₅)", "फस्फोरस (P₂O₅)"), "kg/ha", 0, Infinity],
      ["k", tr("Potassium (K₂O)", "पोटास (K₂O)"), "kg/ha", 0, Infinity],
      ["om", tr("Organic matter", "प्राङ्गारिक पदार्थ"), "%", 0, 100],
      ["soc", tr("Soil organic carbon", "माटोको प्राङ्गारिक कार्बन"), "g/kg", 0, Infinity],
      ["sand", tr("Sand", "बालुवा"), "%", 0, 100],
      ["clay", tr("Clay", "चिम्टे माटो"), "%", 0, 100],
    ];
    const values = [];
    for (const [id, label, unit, minimum, maximum] of names) {
      const input = $(`#manual-${id}`);
      if (!input.value.trim()) continue;
      const value = Number(input.value);
      if (!Number.isFinite(value) || value < minimum || value > maximum) {
        window.SmartAgros.setNotice(result, tr(`${label} is outside the valid range.`, `${label} को मान मान्य सीमाभन्दा बाहिर छ।`), "warning");
        result.classList.remove("hidden");
        return;
      }
      values.push(tile(esc(label), `${number(value, id === "ph" || id === "om" || id === "n" ? 2 : 1)} ${unit}`.trim()));
    }
    if (!values.length) {
      window.SmartAgros.setNotice(result, tr("Enter at least one value from the soil-test report.", "माटो जाँच रिपोर्टबाट कम्तीमा एउटा मान लेख्नुहोस्।"), "warning");
      result.classList.remove("hidden");
      return;
    }
    result.className = "";
    result.innerHTML = `<p><b>${esc(tr("Farmer-entered soil-test values", "किसानले लेखेका माटो जाँचका मान"))}</b></p><div class="data-grid">${values.join("")}</div>`;
    result.classList.remove("hidden");
  }

  function initSoilPage() {
    if (!$("[data-load-soil]")) return;
    $("[data-load-soil]").addEventListener("click", loadSoil);
    $("[data-compare-soil]").addEventListener("click", renderManualSoil);
    document.addEventListener("smartagros:language", () => {
      renderSoilView();
      if (!$("#manual-result").classList.contains("hidden")) renderManualSoil();
    });
  }

  function monthlyClimate(data) {
    if (Array.isArray(data?.monthly)) return data.monthly;
    if (Array.isArray(data?.daily?.time)) return Engine.normals(data.daily);
    return null;
  }

  let weatherView = null;
  function renderWeatherView() {
    if (!weatherView) return;
    const { forecast, climate, forecastError, climateError } = weatherView;
    const status = $("#weather-status");
    const currentBox = $("#weather-current");
    const dailyTable = $("#forecast-table");
    if (forecast?.weather?.current) {
      const current = forecast.weather.current;
      currentBox.className = "";
      currentBox.innerHTML = `<div class="data-grid">${
        tile(tr("Temperature", "तापक्रम"), `${number(current.temperature_2m)} °C`, forecast.source === "MET Norway Locationforecast" ? tr("Forecast at observation time", "अवलोकन समयको पूर्वानुमान") : "") +
        tile(tr("Humidity", "आर्द्रता"), `${number(current.relative_humidity_2m, 0)} %`) +
        tile(tr("Precipitation", "वर्षा"), `${number(current.precipitation)} mm`, tr("At the reported observation time", "दिइएको अवलोकन समयको")) +
        tile(tr("Elevation", "उचाइ"), `${number(forecast.weather.elevation)} m`, tr("Gridded estimate", "ग्रिडमा आधारित अनुमान"))
      }</div>`;
    } else {
      currentBox.className = "empty-state";
      currentBox.textContent = forecastError
        ? providerError(forecastError, tr("Current weather is unavailable from Open-Meteo and MET Norway for this request.", "यस अनुरोधमा Open-Meteo र MET Norway बाट हालको मौसम उपलब्ध भएन।"))
        : tr("Current conditions were not included by the provider.", "स्रोतले हालको अवस्था दिएको छैन।");
    }
    const daily = forecast?.weather?.daily;
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kathmandu", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(new Date());
    const forecastIndices = Array.isArray(daily?.time)
      ? daily.time.flatMap((date, index) => date >= today ? [index] : []).slice(0, 7)
      : [];
    const dates = forecastIndices.map(index => daily.time[index]);
    if (dates.length) {
      const headers = [tr("Date", "मिति"), tr("Low / high", "न्यूनतम / अधिकतम"), tr("Rain", "वर्षा"), tr("Rain chance", "वर्षा सम्भावना")];
      const rows = dates.map((date, row) => {
        const index = forecastIndices[row];
        return `<tr><td>${esc(new Date(`${date}T12:00:00`).toLocaleDateString(ne() ? "ne-NP" : "en-NP", { weekday: "short", day: "numeric", month: "short" }))}</td><td>${number(daily.temperature_2m_min?.[index], 0)} / ${number(daily.temperature_2m_max?.[index], 0)} °C</td><td>${number(daily.precipitation_sum?.[index], 1)} mm</td><td>${number(daily.precipitation_probability_max?.[index], 0)}${daily.precipitation_probability_max?.[index] == null ? "" : "%"}</td></tr>`;
      }).join("");
      dailyTable.innerHTML = `<thead><tr>${headers.map(header => `<th>${header}</th>`).join("")}</tr></thead><tbody>${rows}</tbody>`;
    } else {
      dailyTable.innerHTML = "";
    }
    const forecastSource = forecast?.source || tr("Forecast sources: Open-Meteo · MET Norway", "पूर्वानुमान स्रोत: Open-Meteo · MET Norway");
    $("#weather-source").textContent = forecastError
      ? `${tr("Forecast unavailable from checked sources", "जाँचिएका स्रोतबाट पूर्वानुमान उपलब्ध छैन")} · Open-Meteo · MET Norway`
      : `${forecastSource}${forecast?.weather?.timezone ? ` · ${forecast.weather.timezone}` : ""}`;
    window.SmartAgros.setNotice(status,
      forecastError
        ? tr("Forecast providers did not return usable data. Historical climate may still be available below.", "पूर्वानुमान स्रोतबाट प्रयोग गर्न मिल्ने तथ्याङ्क आएन। तल ऐतिहासिक जलवायु उपलब्ध हुन सक्छ।")
        : dates.length
          ? tr("Forecast loaded. Rainfall and temperatures are modelled forecasts, not local station observations.", "पूर्वानुमान प्राप्त भयो। वर्षा र तापक्रम मोडेल पूर्वानुमान हुन्, स्थानीय स्टेशनको मापन होइनन्।")
          : tr("No upcoming forecast days were returned. Retry or choose another location.", "आगामी दिनको पूर्वानुमान प्राप्त भएन। फेरि प्रयास गर्नुहोस् वा अर्को स्थान छान्नुहोस्।"),
      forecastError || !dates.length ? "warning" : "success");
    const climateResult = $("#climate-result");
    if (climate?.monthly?.length === 12 &&
        climate.monthly.every(month => month && ["t", "rh", "rain"].every(key => Number.isFinite(month[key])))) {
      const header = [tr("Month", "महिना"), tr("Mean temp.", "औसत तापक्रम"), tr("Rain", "वर्षा"), tr("Humidity", "आर्द्रता")];
      const rows = climate.monthly.map((month, index) => `<tr><td>${esc(new Date(2024, index, 1).toLocaleDateString(ne() ? "ne-NP" : "en-NP", { month: "long" }))}</td><td>${number(month.t)} °C</td><td>${number(month.rain, 0)} mm</td><td>${number(month.rh, 0)}%</td></tr>`).join("");
      climateResult.className = "";
      climateResult.innerHTML = `<div class="table-wrap"><table class="forecast-table"><thead><tr>${header.map(value => `<th>${value}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`;
      $("#climate-source").textContent = `${climate.source || "Open-Meteo · NASA POWER"}${climate.period ? ` · ${climate.period}` : ""} · ${tr("Long-term climate context, not a future-date forecast", "दीर्घकालीन जलवायु सन्दर्भ, भविष्यको मितिको पूर्वानुमान होइन")}`;
    } else {
      climateResult.className = "empty-state";
      climateResult.textContent = climateError
        ? tr("Historical climate data could not be loaded from the configured archive sources.", "निर्धारित अभिलेख स्रोतबाट ऐतिहासिक जलवायु तथ्याङ्क आउन सकेन।")
        : tr("No usable monthly climate history was returned.", "प्रयोग गर्न मिल्ने महिनावारी जलवायु इतिहास प्राप्त भएन।");
      $("#climate-source").textContent = "Open-Meteo Historical Weather API · NASA POWER";
    }
  }

  async function loadWeather() {
    let coordinates;
    try { coordinates = point(); } catch (error) {
      window.SmartAgros.setNotice($("#weather-status"), error.message, "warning");
      return;
    }
    window.SmartAgros.setNotice($("#weather-status"), tr("Loading forecast and climate history…", "पूर्वानुमान र जलवायु इतिहास ल्याउँदै…"));
    $("#weather-current").className = "loading";
    $("#weather-current").textContent = "";
    $("#forecast-table").innerHTML = "";
    $("#climate-result").className = "loading";
    $("#climate-result").textContent = "";
    const query = `lat=${coordinates.latitude}&lon=${coordinates.longitude}`;
    const [forecastResult, climateResult] = await Promise.allSettled([
      json(`/api/weather?${query}`), json(`/api/climate?${query}`),
    ]);
    let climate = climateResult.status === "fulfilled" ? climateResult.value : null;
    let climateError = climateResult.status === "rejected" ? climateResult.reason : null;
    if (climate) {
      try {
        const monthly = monthlyClimate(climate);
        if (!monthly) throw new Error("No monthly climate history was returned.");
        climate = { ...climate, monthly };
      } catch (error) {
        climateError = error;
        climate = null;
      }
    }
    weatherView = {
      forecast: forecastResult.status === "fulfilled" ? forecastResult.value : null,
      climate,
      forecastError: forecastResult.status === "rejected" ? forecastResult.reason : null,
      climateError,
    };
    renderWeatherView();
  }

  function initWeatherPage() {
    if (!$("[data-load-weather]")) return;
    $("[data-load-weather]").addEventListener("click", loadWeather);
    $("[data-retry-weather]").addEventListener("click", loadWeather);
    document.addEventListener("smartagros:language", renderWeatherView);
  }

  let cropView = null;
  function initCropPage() {
    const select = $("#crop-choice");
    if (!select || typeof CROPS === "undefined") return;
    select.innerHTML = CROPS.map(crop => `<option value="${esc(crop.id)}">${esc(ne() ? crop.ne : crop.en)}</option>`).join("");
    select.addEventListener("change", () => renderPreservation());
    fieldSelectorChanged(field => {
      $("#crop-water-available").checked = ["reliable", "limited"].includes(field.waterAccess);
      if (field.crop && CROPS.some(crop => crop.id === field.crop)) select.value = field.crop;
    });
    loadFields();
    $("[data-load-crops]").addEventListener("click", loadCrops);
    $("[data-retry-crops]").addEventListener("click", loadCrops);
    document.addEventListener("smartagros:language", () => {
      const previous = select.value;
      select.innerHTML = CROPS.map(crop => `<option value="${esc(crop.id)}">${esc(ne() ? crop.ne : crop.en)}</option>`).join("");
      select.value = previous;
      renderCropView();
      renderPreservation();
    });
    renderPreservation();
  }

  const preserveText = id => {
    if (["rice", "wheat", "barley", "maize", "millet", "buckwheat", "lentil", "chickpea", "pea", "soybean", "mustard"].includes(id)) {
      return tr(
        "Dry grain or pulses thoroughly before storage; remove damaged material, keep stores clean, dry and pest-resistant, and inspect regularly. Follow local guidance for safe grain moisture and pest control.",
        "भण्डारणअघि अन्न वा दाल राम्रोसँग सुकाउनुहोस्; बिग्रेका दाना हटाई भण्डार सफा, सुख्खा र किरारोधी राख्नुहोस्। नियमित जाँच गर्नुहोस् र सुरक्षित चिस्यान तथा किरा नियन्त्रणबारे स्थानीय सल्लाह लिनुहोस्।",
      );
    }
    if (["potato", "onion", "ginger"].includes(id)) {
      return tr(
        "Handle gently, sort damaged produce, and cure or dry where appropriate before keeping it in a cool, shaded, well-ventilated place. Avoid sealing wet produce; storage needs differ by crop and variety.",
        "सावधानीपूर्वक टिप्नुहोस्, चोट लागेको उत्पादन छुट्याउनुहोस् र आवश्यकताअनुसार सुकाएर वा निको पारेर चिसो, छायाँ र हावा चल्ने ठाउँमा राख्नुहोस्। भिजेको उत्पादन बन्द भाँडोमा नराख्नुहोस्; बाली र जातअनुसार भण्डारण फरक हुन्छ।",
      );
    }
    return tr(
      "Harvest at a suitable maturity, keep produce out of direct sun, use clean containers, remove damaged items and cool or market promptly. Check crop-specific handling advice with your local agriculture office.",
      "उचित परिपक्वतामा टिप्नुहोस्, घामबाट जोगाउनुहोस्, सफा भाँडो प्रयोग गर्नुहोस्, बिग्रेका उत्पादन हटाउनुहोस् र चाँडै चिस्याउनुहोस् वा बजार पुर्‍याउनुहोस्। बालीविशेष हेरचाह स्थानीय कृषि कार्यालयसँग सोध्नुहोस्।",
    );
  };

  function renderPreservation() {
    const box = $("#preservation-advice");
    if (!box) return;
    const crop = CROPS.find(item => item.id === $("#crop-choice").value);
    box.textContent = crop ? preserveText(crop.id) : tr("Select a crop to see general handling reminders.", "सामान्य हेरचाहका कुरा हेर्न बाली छान्नुहोस्।");
  }

  function renderCropView() {
    if (!cropView) return;
    const box = $("#crop-results");
    const status = $("#crop-status");
    const { soil, climate, elevation, source, error, ranked } = cropView;
    if (error || !soil || !climate || !Number.isFinite(elevation)) {
      box.className = "empty-state";
      box.textContent = error
        ? providerError(error, tr("Required soil or climate information is unavailable.", "आवश्यक माटो वा जलवायु जानकारी उपलब्ध छैन।"))
        : tr("Crop screening needs a usable soil pH and texture, 12 monthly climate values and elevation. No recommendation is shown when these inputs are missing.", "बाली जाँचका लागि माटोको pH र बनोट, १२ महिनाको जलवायु र उचाइ चाहिन्छ। यी तथ्य नहुँदा सिफारिस देखाइँदैन।");
      $("#crop-source").textContent = tr("Checked: NARC Digital Soil Map · ISRIC SoilGrids · Open-Meteo · NASA POWER.", "जाँच गरिएका स्रोत: NARC डिजिटल माटो नक्सा · ISRIC SoilGrids · Open-Meteo · NASA POWER।");
      window.SmartAgros.setNotice(status, tr("Crop screening could not be completed with the available evidence.", "उपलब्ध तथ्यबाट बाली जाँच पूरा गर्न सकिएन।"), "warning");
      return;
    }
    const waterAvailable = $("#crop-water-available").checked;
    const selectedId = $("#crop-choice").value;
    const displayed = ranked.slice(0, 8);
    const verdict = a => a.verdict === "good" ? tr("Good match", "राम्रो मेल") : a.verdict === "care" ? tr("Possible with care", "ध्यान दिए सम्भव") : tr("Poor match", "कम मेल");
    box.className = "result-list";
    box.innerHTML = displayed.map(item => {
      const scoreClass = item.verdict === "good" ? "" : item.verdict === "care" ? "care" : "unsuitable";
      const factorNames = { temp: tr("temperature", "तापक्रम"), rain: tr("seasonal rain", "मौसमी वर्षा"), ph: tr("soil pH", "माटोको pH"), tex: tr("texture", "बनोट"), alt: tr("elevation", "उचाइ") };
      const weakest = item.factors.filter(factor => factor.score === item.score).map(factorNames[factor.key]).join(", ");
      return `<article class="result-card"><div class="result-title"><strong>${esc(ne() ? item.crop.ne : item.crop.en)}${item.crop.id === selectedId ? ` · ${esc(tr("selected", "छानिएको"))}` : ""}</strong><span class="score ${scoreClass}">${esc(verdict(item))} · ${item.score}/100</span></div><p>${esc(tr("Usual sowing", "सामान्य रोपाइँ"))}: ${esc(new Date(2024, item.season.start - 1, 1).toLocaleDateString(ne() ? "ne-NP" : "en-NP", { month: "long" }))} · ${item.season.len} ${esc(tr("months", "महिना"))} ${item.crop.perennial ? `· ${esc(tr("perennial", "बहुवर्षीय"))}` : ""}</p><p>${esc(tr("Weakest match factor", "सबैभन्दा कमजोर मेल"))}: ${esc(weakest || "–")}; ${esc(tr("rainfall assumptions include", "वर्षा मेलमा"))} ${waterAvailable ? esc(tr("available irrigation", "सिँचाइ उपलब्ध")) : esc(tr("rain-fed conditions", "वर्षामा निर्भर अवस्था"))}.</p></article>`;
    }).join("");
    const chosen = ranked.find(item => item.crop.id === selectedId);
    if (chosen && !displayed.some(item => item.crop.id === selectedId)) {
      box.insertAdjacentHTML("beforeend", `<article class="result-card"><div class="result-title"><strong>${esc(ne() ? chosen.crop.ne : chosen.crop.en)} · ${esc(tr("selected crop", "छानिएको बाली"))}</strong><span class="score unsuitable">${esc(verdict(chosen))} · ${chosen.score}/100</span></div></article>`);
    }
    if (chosen) {
      const names = {
        temp: [tr("Season temperature", "सिजनको तापक्रम"), "°C"],
        rain: [tr("Season rainfall", "सिजनको वर्षा"), "mm"],
        ph: [tr("Soil pH", "माटोको pH"), ""],
        tex: [tr("Soil texture", "माटोको बनोट"), ""],
        alt: [tr("Elevation", "उचाइ"), "m"],
      };
      const factors = chosen.factors.map(factor => {
        const [label, unit] = names[factor.key];
        const value = typeof factor.value === "number" ? number(factor.value, factor.key === "temp" || factor.key === "ph" ? 1 : 0) : factor.value;
        const target = factor.need
          ? `${tr("reference", "सन्दर्भ")}: ${factor.need[0]}–${factor.need[1]} ${unit}`
          : "";
        return `<li>${esc(label)}: <b>${esc(value)} ${unit}</b>${target ? ` · ${esc(target)}` : ""} · ${factor.score}/100</li>`;
      }).join("");
      box.insertAdjacentHTML("beforeend", `<article class="result-card"><div class="result-title"><strong>${esc(tr("Selected crop assessment", "छानिएको बालीको मूल्याङ्कन"))}: ${esc(ne() ? chosen.crop.ne : chosen.crop.en)}</strong><span class="score">${esc(verdict(chosen))}</span></div><ul>${factors}</ul><p>${esc(tr("The overall score is the weakest listed match factor. Check local varieties, drainage, slope, pests and market access before planting.", "समग्र अंक सूचीमा सबैभन्दा कमजोर मेल हो। रोप्नुअघि स्थानीय जात, निकास, भिरालोपन, किरा र बजार पहुँच जाँच्नुहोस्।"))}</p></article>`);
    }
    window.SmartAgros.setNotice(status,
      tr("Ranked comparison loaded. Scores are screening indicators—not yield or profit predictions.", "क्रमबद्ध तुलना प्राप्त भयो। अंक प्रारम्भिक सूचक हुन्—उत्पादन वा नाफाको भविष्यवाणी होइनन्।"),
      "success");
    const estimated = harvestEstimate(chosen || ranked[0], climate, forecastWeather);
    if (estimated) box.insertAdjacentHTML("afterbegin", `<article class="result-card"><div class="result-title"><strong>${esc(tr("Harvest rainfall outlook", "कटानी समयको वर्षा अनुमान"))}</strong><span class="score">${esc(estimated.label)}</span></div><p>${esc(estimated.description)}</p></article>`);
    $("#crop-source").textContent = `${source || "NARC Digital Soil Map · ISRIC SoilGrids"} · ${cropView.climateSource || "Open-Meteo · NASA POWER"} · ${tr("soil and climate model estimates", "माटो र जलवायु मोडेल अनुमान")}`;
  }

  let forecastWeather = null;
  function harvestEstimate(assessment, climate, forecast) {
    if (!assessment || !climate?.monthly) return null;
    const entered = $("#planting-date")?.value;
    let date;
    if (entered) {
      const [year, month, day] = entered.split("-").map(Number);
      date = new Date(year, month - 1, day, 12);
      const originalDay = date.getDate();
      date.setDate(1);
      date.setMonth(date.getMonth() + assessment.season.len);
      date.setDate(Math.min(originalDay, new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()));
    } else {
      const month = (assessment.season.start - 1 + assessment.season.len) % 12;
      const reference = new Date();
      date = new Date(reference.getFullYear(), month, 15, 12);
      if (date < reference) date.setFullYear(date.getFullYear() + 1);
    }
    const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    const daily = forecast?.daily;
    const forecastIndex = daily?.time?.indexOf(iso) ?? -1;
    if (forecastIndex >= 0) {
      const rain = daily.precipitation_sum?.[forecastIndex];
      return {
        label: iso,
        description: Number.isFinite(rain)
          ? tr(`7-day forecast rainfall near the estimated harvest date: ${number(rain, 1)} mm. Recheck nearer harvest.`, `अनुमानित कटानी मितिनजिक ७ दिनको पूर्वानुमान वर्षा: ${number(rain, 1)} mm। कटानी नजिकिँदा फेरि जाँच्नुहोस्।`)
          : tr("The short-range forecast does not report rainfall for that date.", "छोटो अवधिको पूर्वानुमानले त्यस मितिको वर्षा दिएको छैन।"),
      };
    }
    const normal = climate.monthly[date.getMonth()];
    return {
      label: date.toLocaleDateString(ne() ? "ne-NP" : "en-NP", { month: "short", year: "numeric" }),
      description: tr(
        `Estimated harvest: ${iso}. Typical rainfall for that month is ${number(normal?.rain, 0)} mm; this is a historical climate average, not a forecast for that harvest.`,
        `अनुमानित कटानी: ${iso}। त्यो महिनाको सामान्य वर्षा ${number(normal?.rain, 0)} mm हो; यो ऐतिहासिक जलवायु औसत हो, कटानीको पूर्वानुमान होइन।`,
      ),
    };
  }

  async function loadCrops() {
    let coordinates;
    try { coordinates = point(); } catch (error) {
      window.SmartAgros.setNotice($("#crop-status"), error.message, "warning");
      return;
    }
    window.SmartAgros.setNotice($("#crop-status"), tr("Comparing available soil, climate and elevation data…", "उपलब्ध माटो, जलवायु र उचाइको तुलना हुँदैछ…"));
    $("#crop-results").className = "loading";
    $("#crop-results").textContent = "";
    const query = `lat=${coordinates.latitude}&lon=${coordinates.longitude}`;
    const [soilResult, climateResult, weatherResult] = await Promise.allSettled([
      json(`/api/soil?${query}`), json(`/api/climate?${query}`), json(`/api/weather?${query}`),
    ]);
    const soilData = soilResult.status === "fulfilled" ? soilResult.value : null;
    const soil = soilRecord(soilData?.soil);
    const rawClimateData = climateResult.status === "fulfilled" ? climateResult.value : null;
    let climateData = rawClimateData;
    if (climateData) {
      try {
        const monthly = monthlyClimate(climateData);
        if (!monthly) throw new Error("No monthly climate history was returned.");
        climateData = { ...climateData, monthly };
      } catch {
        climateData = { ...climateData, monthly: null };
      }
    }
    const forecastData = weatherResult.status === "fulfilled" ? weatherResult.value : null;
    const climate = climateData?.monthly;
    const elevation = Number.isFinite(forecastData?.weather?.elevation)
      ? forecastData.weather.elevation : climateData?.elevation;
    let ranked = null, error = null;
    if (soilResult.status === "rejected") error = soilResult.reason;
    else if (climateResult.status === "rejected") error = climateResult.reason;
    else if (!soil || !Number.isFinite(soil.sand) || !Number.isFinite(soil.clay)) error = new Error(tr("Mapped soil texture is unavailable; suitability is withheld.", "नक्साङ्कित माटोको बनोट उपलब्ध छैन; उपयुक्तता जाँच रोकिएको छ।"));
    else if (!Array.isArray(climate) || climate.length !== 12) error = new Error(tr("Usable monthly climate history is unavailable.", "प्रयोग गर्न मिल्ने महिनावारी जलवायु इतिहास उपलब्ध छैन।"));
    else if (!Number.isFinite(elevation)) error = new Error(tr("Elevation is unavailable for this location.", "यस स्थानको उचाइ उपलब्ध छैन।"));
    else if (!climate.every(month => month && ["t", "rh", "rain"].every(key => Number.isFinite(month[key])))) {
      error = new Error(tr("Monthly climate history is incomplete.", "महिनावारी जलवायु इतिहास अपूरो छ।"));
    } else {
      try { ranked = Engine.rank(CROPS, soil, climate, elevation, $("#crop-water-available").checked); }
      catch (caught) { error = caught; }
    }
    forecastWeather = forecastData?.weather || null;
    cropView = {
      soil, climate, elevation, ranked, error,
      source: soilData?.source,
      climateSource: climateData?.source,
    };
    renderCropView();
  }

  function irrigationMethods(crop, condition, waterAccess) {
    if (crop?.paddy) return tr(
      "Rice is commonly grown with controlled basin water management on suitable level fields. Keep bunds and outlets managed; follow local guidance on safe water depth and drainage rather than maintaining unnecessarily deep standing water.",
      "धान उपयुक्त समथर खेतमा ड्याङभित्र पानीको नियन्त्रणसहित लगाइन्छ। आली र निकास व्यवस्थापन गर्नुहोस्; आवश्यकभन्दा गहिरो पानी जमाउनुको सट्टा सुरक्षित पानीको सतह र निकासबारे स्थानीय सल्लाह लिनुहोस्।",
    );
    if (condition === "dry" || waterAccess === "limited") return tr(
      "With limited water, localized drip can reduce wetted area for many row crops if filtration, pressure and maintenance are feasible. Check soil moisture and avoid water stress at flowering.",
      "पानी सीमित हुँदा फिल्टर, दबाब र मर्मत सम्भव भए धेरै लाइन बालीमा थोपा सिँचाइले भिज्ने क्षेत्र घटाउन सक्छ। माटोको चिस्यान जाँच्नुहोस् र फूल लाग्ने बेला पानीको तनाव नदिनुहोस्।",
    );
    return tr(
      "For a reasonably level plot, compare furrow or basin watering with localized drip. On sloping or erosion-prone land, avoid uncontrolled surface flow and seek local design advice before installing a system.",
      "मिलेको समथर खेतमा कुलो वा ड्याङ सिँचाइ र थोपा सिँचाइ तुलना गर्नुहोस्। भिरालो वा माटो बग्ने जोखिम भएको जमिनमा अनियन्त्रित सतही बहाव रोक्नुहोस् र प्रणाली जडानअघि स्थानीय डिजाइन सल्लाह लिनुहोस्।",
    );
  }

  let irrigationView = null;
  function renderIrrigationView() {
    if (!irrigationView) return;
    const box = $("#irrigation-result");
    const { result, error, method } = irrigationView;
    if (error || !result) {
      box.className = "empty-state";
      box.textContent = error || tr("The model could not calculate a watering plan from the available inputs.", "उपलब्ध तथ्यबाट सिँचाइ योजना निकाल्न सकिएन।");
      $("#irrigation-source").textContent = `${tr("Checked inputs", "जाँच गरिएका तथ्य")}: NARC · ISRIC SoilGrids · Open-Meteo · MET Norway`;
      window.SmartAgros.setNotice($("#irrigation-status"), tr("Recommendation withheld when a required measurement or forecast value is missing.", "आवश्यक मापन वा पूर्वानुमान नभए सिफारिस रोकिएको छ।"), "warning");
      return;
    }
    box.className = "";
    const action = result.action === "irrigate"
      ? [tr("Irrigation is recommended today", "आज सिँचाइ गर्न सिफारिस"), "warning"]
      : result.action === "wait"
        ? [tr("Wait: useful rain is forecast", "पर्खनुहोस्: उपयोगी वर्षाको सम्भावना"), "warning"]
        : [tr("No irrigation needed today", "आज सिँचाइ आवश्यक छैन"), "success"];
    const content = result.action === "irrigate"
      ? `<p>${esc(tr("Planning estimate", "योजना अनुमान"))}: <b>${number(result.gross, 0)} mm</b> ${esc(tr("gross application", "कुल सिँचाइ"))}; approximately ${Math.round(result.gross * 508.72).toLocaleString()} L/ropani (${Math.round(result.gross * 338.63).toLocaleString()} L/kattha).</p>`
      : result.action === "wait"
        ? `<p>${esc(tr("Estimated usable forecast rain within 3 days", "३ दिनभित्र अनुमानित उपयोगी वर्षा"))}: <b>${number(result.rain3, 1)} mm</b>. ${esc(tr("Check field conditions again tomorrow.", "भोलि खेतको अवस्था फेरि हेर्नुहोस्।"))}</p>`
        : `<p>${result.inDays ? esc(tr(`Water may be needed in about ${result.inDays} day(s).`, `करिब ${result.inDays} दिनपछि पानी चाहिन सक्छ।`)) : esc(tr("No threshold is reached in the available 7-day forecast.", "उपलब्ध ७ दिनको पूर्वानुमानमा सिँचाइ सीमा पुगेको छैन।"))}</p>`;
    box.innerHTML = `<div class="notice" data-kind="${action[1]}"><b>${esc(action[0])}</b>${content}</div><div class="data-grid" style="margin-top:12px">${tile(tr("Modelled root-zone deficit", "मोडेल जराक्षेत्र पानी कमी"), `${number(result.D, 0)} mm`)}${tile(tr("Trigger threshold", "सिँचाइ सीमा"), `${number(result.raw, 0)} mm`)}${tile(tr("Crop water use today", "आज बालीको पानी खपत"), `${number(result.etc, 1)} mm`)}${tile(tr("Suggested method", "सुझाइएको विधि"), esc(method), tr("General selection guide; verify on the field", "सामान्य विधि मार्गदर्शन; खेतमा पुष्टि गर्नुहोस्"))}</div><details><summary>${esc(tr("How this estimate was calculated", "यो अनुमान कसरी निकालियो"))}</summary><p>${esc(tr("FAO-56 style daily root-zone water balance using the selected crop stage, reported field observation (or last irrigation), mapped texture and organic matter, reference evapotranspiration and forecast rain.", "छानिएको बाली अवस्था, खेतको अवलोकन (वा अन्तिम सिँचाइ), नक्साङ्कित बनोट र प्राङ्गारिक पदार्थ, सन्दर्भ वाष्पोत्सर्जन तथा पूर्वानुमान वर्षामा आधारित FAO-56 शैलीको दैनिक जराक्षेत्र पानी सन्तुलन।"))}</p><p>${esc(tr("Gross amount assumes 60% overall application efficiency. Actual losses differ by method and field; do not apply this estimate without checking the soil.", "कुल मात्रा ६०% सिँचाइ दक्षता मानेर निकालिएको हो। विधि र खेतअनुसार क्षति फरक हुन्छ; माटो नजाँची यो मात्रा नदिनुहोस्।"))}</p></details>`;
    $("#irrigation-source").textContent = `${irrigationView.source} · ${tr("Weather model estimate, not a sensor reading", "मौसम मोडेल अनुमान, सेन्सर मापन होइन")}`;
    window.SmartAgros.setNotice($("#irrigation-status"), tr("Estimate available. Confirm soil moisture by hand and account for field drainage.", "अनुमान उपलब्ध भयो। हातले माटोको चिस्यान जाँच्नुहोस् र खेतको निकास विचार गर्नुहोस्।"), "success");
  }

  function initIrrigationPage() {
    const select = $("#irrigation-crop");
    if (!select || typeof CROPS === "undefined") return;
    select.innerHTML = CROPS.map(crop => `<option value="${esc(crop.id)}">${esc(ne() ? crop.ne : crop.en)}</option>`).join("");
    const feel = $("#soil-feel");
    $("#last-irrigation").max = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kathmandu" });
    fieldSelectorChanged(field => {
      if (CROPS.some(crop => crop.id === field.crop)) select.value = field.crop;
      if (["dry", "moist", "wet"].includes(field.condition)) feel.value = field.condition;
    });
    loadFields();
    $("[data-calculate-irrigation]").addEventListener("click", calculateIrrigation);
    $("[data-retry-irrigation]").addEventListener("click", calculateIrrigation);
    document.addEventListener("smartagros:language", () => {
      const oldValue = select.value;
      select.innerHTML = CROPS.map(crop => `<option value="${esc(crop.id)}">${esc(ne() ? crop.ne : crop.en)}</option>`).join("");
      select.value = oldValue;
      renderIrrigationView();
    });
  }

  async function calculateIrrigation() {
    let coordinates;
    try { coordinates = point(); } catch (error) {
      window.SmartAgros.setNotice($("#irrigation-status"), error.message, "warning");
      return;
    }
    window.SmartAgros.setNotice($("#irrigation-status"), tr("Checking soil, crop and forecast data…", "माटो, बाली र पूर्वानुमानका तथ्य जाँच हुँदैछ…"));
    $("#irrigation-result").className = "loading";
    $("#irrigation-result").textContent = "";
    const query = `lat=${coordinates.latitude}&lon=${coordinates.longitude}`;
    const [soilResult, weatherResult] = await Promise.allSettled([
      json(`/api/soil?${query}`), json(`/api/weather?${query}`),
    ]);
    const raw = soilResult.status === "fulfilled" ? soilResult.value : null;
    const forecast = weatherResult.status === "fulfilled" ? weatherResult.value : null;
    let soil = soilRecord(raw?.soil);
    const manualValues = ["om", "sand", "clay"].map(key => $(`#irrigation-soil-${key}`).value.trim());
    const manualStarted = manualValues.some(value => value !== "");
    const manualSoil = manualValues.map(value => value === "" ? null : Number(value));
    const manualInvalid = manualStarted && (
      manualSoil.some(value => !Number.isFinite(value) || value < 0 || value > 100)
      || manualSoil[1] + manualSoil[2] > 100
    );
    const manualUsed = manualStarted && !manualInvalid;
    if (manualUsed) {
      soil = { ...(soil || {}), om: manualSoil[0], sand: manualSoil[1], clay: manualSoil[2], silt: 100 - manualSoil[1] - manualSoil[2] };
    }
    const crop = CROPS.find(item => item.id === $("#irrigation-crop").value);
    const daily = forecast?.weather?.daily;
    const current = forecast?.weather?.current;
    let result = null, error = null;
    if (manualInvalid) error = tr("Enter valid values for all three soil-test fields; sand + clay must not exceed 100%.", "माटो जाँचका तीनै मान सही लेख्नुहोस्; बालुवा र चिम्टे माटोको योग १००% भन्दा बढी हुनुहुँदैन।");
    else if (soilResult.status === "rejected" && !soil) error = tr("Soil texture and organic matter are unavailable. Enter the values from a recent soil test below.", "माटोको बनोट र प्राङ्गारिक पदार्थ उपलब्ध छैन। तल हालैको माटो जाँचका मान हाल्नुहोस्।");
    else if (!soil || !Number.isFinite(soil.om) || !Number.isFinite(soil.sand) || !Number.isFinite(soil.clay)) error = tr("Irrigation calculation needs soil texture and organic matter. Enter sand, clay and organic matter from a soil test.", "सिँचाइ गणनाका लागि माटोको बनोट र प्राङ्गारिक पदार्थ चाहिन्छ। माटो जाँचबाट बालुवा, चिम्टे माटो र प्राङ्गारिक पदार्थका मान हाल्नुहोस्।");
    else if (!crop?.kc) error = tr("A crop water-use coefficient is not available for this crop.", "यस बालीको पानी उपयोग गुणांक उपलब्ध छैन।");
    else if (weatherResult.status === "rejected" || !daily || !current) error = tr("Current forecast data is unavailable.", "हालको पूर्वानुमान उपलब्ध छैन।");
    else if (!Array.isArray(daily.time) || daily.time.length < 7
      || !Array.isArray(daily.precipitation_sum) || daily.precipitation_sum.length < 7
      || !Array.isArray(daily.et0_fao_evapotranspiration) || daily.et0_fao_evapotranspiration.length < 7
      || daily.precipitation_sum.slice(0, 7).some(value => !Number.isFinite(value))
      || daily.et0_fao_evapotranspiration.slice(0, 7).some(value => !Number.isFinite(value))) {
      error = tr("The forecast is missing rainfall or reference evapotranspiration (ET₀); irrigation advice is withheld.", "पूर्वानुमानमा वर्षा वा सन्दर्भ वाष्पोत्सर्जन (ET₀) छैन; सिँचाइ सल्लाह रोकिएको छ।");
    } else {
      const days = daily.time.map((date, index) => ({
        date,
        rain: daily.precipitation_sum[index],
        et0: daily.et0_fao_evapotranspiration[index],
        prob: daily.precipitation_probability_max?.[index] ?? null,
      }));
      const today = daily.time.indexOf(current.time.slice(0, 10));
      if (today < 0) error = tr("Today's date was not present in the forecast.", "पूर्वानुमानमा आजको मिति थिएन।");
      else {
        const theta = moistureFromForecast(forecast.weather);
        result = Engine.irrigation(crop, soil, days, today, {
          stage: Number($("#growth-stage").value),
          last: $("#last-irrigation").value || null,
          feel: $("#soil-feel").value,
          theta,
        });
        if (!result) error = tr("Enter a recent irrigation date or perform the soil squeeze test so the water balance has an observed starting point.", "पानी सन्तुलनको सुरुवाती अवस्था जान्न अन्तिम सिँचाइ मिति लेख्नुहोस् वा माटो निचोरेर जाँच्नुहोस्।");
      }
    }
    const field = selectedField($("[data-field-select]"));
    const method = irrigationMethods(crop, $("#soil-feel").value || field?.condition, field?.waterAccess);
    irrigationView = {
      result, error, method,
      source: [manualUsed ? tr("farmer-entered soil test", "किसानले दिएको माटो जाँच") : raw?.source, forecast?.source].filter(Boolean).join(" · ") || "NARC · ISRIC SoilGrids · Open-Meteo · MET Norway",
    };
    renderIrrigationView();
  }

  function initAuthPage() {
    const loginForm = $("#login-form"), registerForm = $("#register-form");
    if (!loginForm || !registerForm) return;
    const forms = $("#auth-forms"), summary = $("#account-summary");
    const setMode = mode => {
      const register = mode === "register";
      loginForm.classList.toggle("hidden", register);
      registerForm.classList.toggle("hidden", !register);
      $$("[data-auth-mode]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.authMode === mode)));
      $("#auth-heading-form").textContent = tr(register ? "Create a SmartAgros account" : "Sign in to SmartAgros", register ? "SmartAgros खाता बनाउनुहोस्" : "SmartAgros मा लगइन");
      window.SmartAgros.setNotice($("#auth-status"), "");
    };
    $$("[data-auth-mode]").forEach(button => button.addEventListener("click", () => setMode(button.dataset.authMode)));
    loginForm.addEventListener("submit", event => submitAuth(event, loginForm, "/api/auth/login"));
    registerForm.addEventListener("submit", event => submitAuth(event, registerForm, "/api/auth/register"));
    $("[data-sign-out]").addEventListener("click", async () => {
      const button = $("[data-sign-out]");
      button.disabled = true;
      try {
        await window.SmartAgros.api("/api/auth/logout", { method: "POST", body: {} });
        summary.classList.add("hidden");
        forms.classList.remove("hidden");
        setMode("login");
        window.SmartAgros.setNotice($("#auth-status"), tr("You have signed out.", "लगआउट भयो।"), "success");
      } catch (error) {
        window.SmartAgros.setNotice($("#auth-status"), error.message, "error");
      } finally { button.disabled = false; }
    });
    window.SmartAgros.refreshAccount().then(user => {
      if (user) {
        forms.classList.add("hidden");
        summary.classList.remove("hidden");
        $("#account-name").textContent = `${user.displayName} · @${user.username}`;
      } else {
        summary.classList.add("hidden");
        forms.classList.remove("hidden");
      }
    });
    document.addEventListener("smartagros:language", () => {
      const active = $$("[data-auth-mode]").find(button => button.getAttribute("aria-pressed") === "true");
      if (active) setMode(active.dataset.authMode);
    });
  }

  async function submitAuth(event, form, path) {
    event.preventDefault();
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    window.SmartAgros.setNotice($("#auth-status"), tr("Please wait…", "कृपया पर्खनुहोस्…"));
    const body = Object.fromEntries(new FormData(form));
    try {
      const data = await window.SmartAgros.api(path, { method: "POST", body });
      await window.SmartAgros.refreshAccount();
      window.SmartAgros.setNotice($("#auth-status"), tr("Account ready. Opening your saved fields…", "खाता तयार भयो। सुरक्षित खेत खोलिँदैछ…"), "success");
      const destination = new URLSearchParams(location.search).get("return");
      const safePages = new Set(["field.html", "soil.html", "weather.html", "crop-advice.html", "irrigation.html"]);
      window.setTimeout(() => { location.href = safePages.has(destination) ? destination : "field.html"; }, 450);
    } catch (error) {
      window.SmartAgros.setNotice($("#auth-status"), error.message || tr("Account request failed.", "खाता अनुरोध सफल भएन।"), "error");
    } finally {
      button.disabled = false;
    }
  }

  function initialize() {
    initSoilPage();
    initWeatherPage();
    initCropPage();
    initIrrigationPage();
    initAuthPage();
  }
  initialize();
})();
