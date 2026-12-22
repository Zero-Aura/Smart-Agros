(()=>{
const $=id=>document.getElementById(id);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>"&#"+c.charCodeAt(0)+";");
let ne=false,D=null,map,marker,run=0,localizedMessages={};
try{ne=localStorage.getItem("smartagros-language")==="ne"}catch{}
const t=(en,np)=>ne?np:en;
const localizedText=(id,en,np)=>{localizedMessages[id]=[en,np];$(id).textContent=t(en,np)};
const name=c=>ne?c.ne:c.en;
const f=(v,d=1)=>v===null||v===undefined?"–":Number(v).toFixed(d);
const MONTHS=[["Jan","जन"],["Feb","फेब्रु"],["Mar","मार्च"],["Apr","अप्रिल"],["May","मे"],["Jun","जुन"],["Jul","जुल"],["Aug","अग"],["Sep","सेप"],["Oct","अक्टु"],["Nov","नोभ"],["Dec","डिसे"]];
const month=i=>MONTHS[i][ne?1:0];
const RATING={Low:"कम",Medium:"मध्यम",High:"धेरै"};
const PH_LABELS={"Extremely acidic":"अत्यन्त अम्लीय","Strongly acidic":"धेरै अम्लीय","Moderately acidic":"मध्यम अम्लीय","Slightly acidic":"अलि अम्लीय","Nearly neutral":"लगभग तटस्थ","Alkaline":"क्षारीय"};
const TEXTURE_LABELS={"Sand":"बालुवा","Loamy sand":"दोमट बालुवा","Sandy loam":"बलौटे दोमट","Loam":"दोमट","Silt loam":"सिल्ट दोमट","Silt":"सिल्ट","Sandy clay loam":"बलौटे चिम्टे दोमट","Clay loam":"चिम्टे दोमट","Silty clay loam":"सिल्टयुक्त चिम्टे दोमट","Sandy clay":"बलौटे चिम्टे माटो","Silty clay":"सिल्टयुक्त चिम्टे माटो","Clay":"चिम्टे माटो"};
const textureName=value=>t(value,TEXTURE_LABELS[value]||value);
const dateLabel=value=>{const[year,monthIndex,day]=value.split("-").map(Number);return`${day} ${month(monthIndex-1)} ${year}`};

async function getJSON(url){
  const c=new AbortController(),timer=setTimeout(()=>c.abort(),30000);
  try{const r=await fetch(url,{signal:c.signal});if(!r.ok)throw new Error("HTTP "+r.status);return await r.json()}
  finally{clearTimeout(timer)}
}
async function soilAt(lat,lon){
  const result=await getJSON(`api/soil?lat=${lat}&lon=${lon}`);
  const soil=Engine.parseSoil(result.soil);
  if(!soil&&result.partial===true){
    const ph=Number(result.soil?.ph);
    if(Number.isFinite(ph)&&ph>2&&ph<11)return{
      soil:{ph,om:null,soc:null,n:null,p:null,k:null,b:null,zn:null,sand:null,silt:null,clay:null},
      source:result.source,
    };
  }
  if(!soil)throw new Error("No usable soil data from configured providers");
  return{soil,source:result.source};
}
function forecastAt(lat,lon){
  return getJSON(`api/weather?lat=${lat}&lon=${lon}`);
}
function validClimate(value){
  return Array.isArray(value?.monthly)&&value.monthly.length===12&&value.monthly.every(m=>
    m&&["t","lo","hi","rh","rain"].every(k=>Number.isFinite(m[k]))&&
    (m.coldest===null||m.coldest===undefined||Number.isFinite(m.coldest)));
}
async function climateAt(lat,lon){
  const year=new Date().getFullYear(),key=`clim:v3:${year}:${lat.toFixed(2)},${lon.toFixed(2)}`;
  try{const c=JSON.parse(localStorage.getItem(key));if(validClimate(c))return c}catch{}
  const j=await getJSON(`api/climate?lat=${lat}&lon=${lon}`);
  if(!Array.isArray(j.monthly)&&!Array.isArray(j.daily?.time))throw new Error("Climate provider returned no daily or monthly records");
  const result={monthly:j.monthly||Engine.normals(j.daily),source:j.source,period:j.period,elevation:j.elevation??null};
  if(!validClimate(result))throw new Error("Climate provider returned incomplete monthly records");
  try{localStorage.setItem(key,JSON.stringify(result))}catch{}
  return result;
}

function setPoint(lat,lon){
  $("lat").value=(+lat).toFixed(4);$("lon").value=(+lon).toFixed(4);
  if(map){marker.setLatLng([lat,lon]);map.setView([lat,lon],Math.max(map.getZoom(),11))}
  clear();
}
function clear(){run++;D=null;$("out").hidden=true;$("out").removeAttribute("aria-busy");$("status").className="";localizedMessages.status=null;$("status").textContent=""}
function setStatus(en,np,state){
  $("status").className=state;
  localizedText("status",en,np);
}
function skeleton(){
  return`<div class="skeleton-grid" aria-hidden="true"><span class="skeleton"></span><span class="skeleton"></span><span class="skeleton"></span></div><div class="skeleton" aria-hidden="true"></div>`;
}
function renderLoading(){
  $("out").hidden=false;
  $("out").setAttribute("aria-busy","true");
  renderOverview();
  ["soil","weather","best","suit","water"].forEach(id=>$(id).innerHTML=skeleton());
}
function renderOverview(){
  const area=parseFloat($("area").value),areaText=Number.isFinite(area)&&area>0
    ?`${f(area,2)} ${esc($("areaUnit").selectedOptions[0]?.textContent||"")}`:"–";
  const fieldName=$("fieldName").value.trim()||t("Unnamed field","नाम नदिएको खेत");
  const crop=current();
  $("field-overview").innerHTML=`<div class="overview-title"><small>${t("Field analysis","खेत विश्लेषण")}</small><b>${esc(fieldName)}</b></div>
    <div class="overview-stat"><small>${t("Location","स्थान")}</small><b>${f(D?.lat??parseFloat($("lat").value),4)}, ${f(D?.lon??parseFloat($("lon").value),4)}</b></div>
    <div class="overview-stat"><small>${t("Field area","खेतको क्षेत्रफल")}</small><b>${areaText}</b></div>
    <div class="overview-stat"><small>${t("Crop selected","छानिएको बाली")}</small><b>${crop?esc(name(crop)):"–"}</b></div>
    <div class="overview-stat"><small>${t("Water access","सिँचाइ सुविधा")}</small><b>${$("irr").checked?t("Available","उपलब्ध"):t("Rain-fed","वर्षामा निर्भर")}</b></div>`;
}

async function analyse(){
  const lat=parseFloat($("lat").value),lon=parseFloat($("lon").value);
  const go=$("go");clear();const mine=run;
  if(!(lat>=26.3&&lat<=30.5&&lon>=80&&lon<=88.25)){setStatus("Please choose a point inside Nepal.","कृपया नेपालभित्रको स्थान छान्नुहोस्।","status-error");return}
  setStatus("Loading available soil, weather and climate data…","माटो, मौसम र जलवायुको उपलब्ध तथ्याङ्क ल्याउँदै…","status-loading");
  go.disabled=true;go.setAttribute("aria-busy","true");renderLoading();
  const[s,w,c]=await Promise.allSettled([soilAt(lat,lon),forecastAt(lat,lon),climateAt(lat,lon)]);
  go.disabled=false;go.removeAttribute("aria-busy");
  if(mine!==run)return;
  const soilResult=s.status==="fulfilled"?s.value:null;
  const climate=c.status==="fulfilled"?c.value:null;
  const soil=soilResult?.soil||null,wx=w.status==="fulfilled"?w.value.weather:null;
  const weatherSource=w.status==="fulfilled"?w.value.source:null;
  const clim=climate?.monthly||null;
  D={lat,lon,soil,wx,clim,elev:wx?.elevation??climate?.elevation??null,
    source:soilResult?.source||null,weatherSource,climateSource:climate?.source||null,climatePeriod:climate?.period||null,
    providerErrors:{soil:s.status==="rejected"||!soil,weather:w.status==="rejected"||!wx,climate:c.status==="rejected"||!clim}};
  const partial=Object.values(D.providerErrors).some(Boolean);
  if(partial)setStatus("Analysis is partial. Available results are shown; check the individual data cards for unavailable sources.","विश्लेषण आंशिक छ। उपलब्ध नतिजा देखाइएको छ; उपलब्ध नभएका स्रोतका लागि सम्बन्धित कार्ड हेर्नुहोस्।","status-partial");
  else setStatus("Analysis updated. Data sources and estimates are identified in each card.","विश्लेषण अद्यावधिक भयो। प्रत्येक कार्डमा तथ्याङ्कका स्रोत र अनुमान छुट्याइएको छ।","status-success");
  $("out").hidden=false;$("out").removeAttribute("aria-busy");render();
}

function render(){
  if(!D)return;
  renderOverview();renderSoil();renderWeather();renderBest();renderSuit();renderWater();
}
const tile=(label,value,sub="",cls="")=>`<div class="tile"><small>${label}</small><b>${value}</b><small class="${cls}">${sub}</small></div>`;
function emptyState(title,message,providers,withRetry=true){
  const icon=`<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M19 10c0 5.5-7 11-7 11S5 15.5 5 10a7 7 0 1 1 14 0Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="12" cy="10" r="2.2" stroke="currentColor" stroke-width="1.7"/></svg>`;
  return`<div class="empty-state"><div class="empty-mark">${icon}</div><div class="empty-copy"><b>${title}</b><p>${message}</p><p class="source-note">${t("Checked sources","जाँच गरिएका स्रोत")}: ${esc(providers)}</p>${withRetry?`<button type="button" class="quiet-button" data-retry>${t("Retry data request","तथ्याङ्क फेरि ल्याउनुहोस्")}</button>`:""}</div></div>`;
}
const manualForm=()=>`<details${D.soil?"":" open"}><summary>${t("I have a soil test report: use my values","मसँग माटो जाँच रिपोर्ट छ: मेरा मान प्रयोग गर्ने")}</summary><div class="row">${
  [["ph","pH","pH"],["om","Organic matter (OM)","प्राङ्गारिक पदार्थ (OM)"],["n","Nitrogen (N)","नाइट्रोजन (N)"],["p","Phosphorus (P₂O₅)","फस्फोरस (P₂O₅)"],["k","Potassium (K₂O)","पोटास (K₂O)"],["sand","Sand %","बालुवा %"],["clay","Clay %","चिम्टे माटो %"]].map(([k,en,np])=>`<label>${t(en,np)}<input type="number" step="any" id="m_${k}" style="width:110px" value="${D.soil?.[k]??""}"></label>`).join("")
}<button id="useManual" type="button">${t("Use these","प्रयोग गर्ने")}</button></div><p id="mErr" class="form-error"></p></details>`;

function renderSoil(){
  const s=D.soil;
  let h="";
  if(s&&!Number.isFinite(s.sand)){
    h+=`<p><span class="note">${esc(D.source||"")} · ${t("ISRIC model estimate for 0–5 cm; not a field test.","ISRIC को ०–५ से.मि. मोडेल अनुमान; खेतको परीक्षण होइन।")}</span></p><div class="grid">`+
      tile("pH",f(s.ph),t(Engine.phClass(s.ph),PH_LABELS[Engine.phClass(s.ph)]||Engine.phClass(s.ph)))+
      (moisture()===null?"":tile(t("Soil moisture now","अहिलेको चिस्यान"),f(100*moisture(),0)+" %",t("weather-model estimate, by volume","मौसम मोडेलको अनुमान")))+
      `</div><div class="fertility-summary"><span>${t("Soil fertility status","माटोको उर्वरता स्थिति")}:</span><b class="note">${t("Not assessed","मूल्याङ्कन गरिएको छैन")}</b><span class="note">${t("N, P and K are not available in this partial response.","यो आंशिक नतिजामा N, P र K उपलब्ध छैनन्।")}</span></div><p class="note">${t("Only pH could be retrieved. Soil texture, organic matter and nutrients are unavailable from this partial response, so crop suitability and irrigation advice are withheld.","pH मात्र प्राप्त भयो। माटोको बनोट, प्राङ्गारिक पदार्थ र पोषक तत्व उपलब्ध नभएकाले बाली उपयुक्तता र सिँचाइ सल्लाह दिइएको छैन।")}</p>`;
  }else if(s){
    const tx=Engine.texture(s.sand,s.silt,s.clay),w=s.om===null?null:Engine.water(s.sand,s.clay,s.om);
    const r=(k,v)=>{const x=Engine.rate(k,v);return x?t(x,RATING[x]):""};
    const cls=(k,v)=>{const x=Engine.rate(k,v);return x==="Low"?"no":x?"good":""};
    const m=moisture();
    const sourceNote=D.source==="NARC Digital Soil Map"
      ?t("NARC Digital Soil Map estimate; not a test of your own field.","NARC डिजिटल माटो नक्साको अनुमान; तपाईंकै खेतको जाँच होइन।")
      :D.source?.startsWith("ISRIC SoilGrids")
        ?t("ISRIC SoilGrids modelled estimate for 0–5 cm. This source does not provide P, K or organic matter here.","ISRIC SoilGrids को ०–५ से.मि. मोडेल अनुमान। यस स्रोतमा P, K र प्राङ्गारिक पदार्थ उपलब्ध छैन।")
        :t("Source: values you entered.","स्रोत: तपाईंले हालेका मान।");
    const sourceLabel=D.source==="manual"?t("Your soil test report","तपाईंको माटो जाँच रिपोर्ट"):D.source||"";
    const organicTile=s.om!==null
      ?tile(t("Organic matter","प्राङ्गारिक पदार्थ"),f(s.om,2)+" %",r("om",s.om),cls("om",s.om))
      :s.soc!==null
        ?tile(t("Soil organic carbon","माटोको प्राङ्गारिक कार्बन"),f(s.soc,1)+" g/kg",t("ISRIC model estimate; not organic matter","ISRIC मोडेल अनुमान; प्राङ्गारिक पदार्थ होइन"))
        :tile(t("Organic matter","प्राङ्गारिक पदार्थ"),"–",t("Not reported by this source","यस स्रोतमा उपलब्ध छैन"));
    h+=`<p>${esc([s.palika,s.district,s.province].filter(Boolean).join(", "))} ${s.parent?"· "+t("Parent soil","पैतृक माटो")+": "+esc(s.parent):""}<br><span class="note">${esc(sourceLabel)} · ${sourceNote}</span></p><div class="grid">`+
      tile("pH",f(s.ph),t(Engine.phClass(s.ph),PH_LABELS[Engine.phClass(s.ph)]||Engine.phClass(s.ph)))+
      tile(t("Nitrogen (N)","नाइट्रोजन (N)"),s.n===null?"–":f(s.n,2)+" %",r("n",s.n),cls("n",s.n))+
      tile(t("Phosphorus (P₂O₅)","फस्फोरस (P₂O₅)"),s.p===null?"–":f(s.p,0)+" kg/ha",r("p",s.p),cls("p",s.p))+
      tile(t("Potassium (K₂O)","पोटास (K₂O)"),s.k===null?"–":f(s.k,0)+" kg/ha",r("k",s.k),cls("k",s.k))+
      organicTile+
      tile(t("Zinc","जिंक"),s.zn===null?"–":f(s.zn,2)+" ppm")+tile(t("Boron","बोरोन"),s.b===null?"–":f(s.b,2)+" ppm")+
      tile(t("Texture","माटोको बनोट"),textureName(tx),`${f(s.sand,0)}% ${t("sand","बालुवा")} · ${f(s.silt,0)}% ${t("silt","सिल्ट")} · ${f(s.clay,0)}% ${t("clay","चिम्टे माटो")}`)+
      tile(t("Water the soil can hold","माटोले थाम्ने पानी"),w?f(1000*(w.fc-w.wp),0)+" mm/m":"–",w?t("estimated from texture and organic matter","बनोट र प्राङ्गारिक पदार्थबाट अनुमान"):t("Organic matter data needed","प्राङ्गारिक पदार्थको तथ्याङ्क चाहिन्छ"))+
      tile(t("Soil moisture now","अहिलेको चिस्यान"),m===null?"–":f(100*m,0)+" %",t("weather-model estimate, by volume","मौसम मोडेलको अनुमान"))+"</div>";
    const nutrientValues=[s.n,s.p,s.k],knownNutrients=nutrientValues.filter(Number.isFinite).length;
    const lowNutrient=knownNutrients>0&&["n","p","k"].some(k=>Engine.rate(k,s[k])==="Low");
    const fertility=knownNutrients===0
      ?[t("Not assessed","मूल्याङ्कन गरिएको छैन"),"note"]
      :knownNutrients<3
        ?[t("Partial NPK data","NPK तथ्याङ्क अपूरो"),"care"]
        :lowNutrient
          ?[t("Needs attention","ध्यान दिनुपर्ने"),"care"]
          :[t("Within reference ranges","सन्दर्भ सीमाभित्र"),"good"];
    h+=`<div class="fertility-summary"><span>${t("Soil fertility status","माटोको उर्वरता स्थिति")}:</span><b class="${fertility[1]}">${fertility[0]}</b><span class="note">${t("Based on available N, P and K reference bands only; not a lab diagnosis.","उपलब्ध N, P र K का सन्दर्भ सीमामा मात्र आधारित; प्रयोगशाला निदान होइन।")}</span></div>`;
    const tips=[];
    if(s.ph<5.5)tips.push(t("Soil is acidic. Ask a soil lab how much agricultural lime to apply.","माटो अम्लीय छ। कृषि चुन कति हाल्ने भनी माटो प्रयोगशालामा सोध्नुहोस्।"));
    if(Engine.rate("om",s.om)==="Low")tips.push(t("Organic matter is low. Add well-rotted compost or farmyard manure, or grow a green manure.","प्राङ्गारिक पदार्थ कम छ। पाकेको कम्पोस्ट वा गोठेमल हाल्नुहोस्।"));
    if(["n","p","k"].some(k=>Engine.rate(k,s[k])==="Low"))tips.push(t("At least one main nutrient is low. Get a soil test before buying fertiliser.","मुख्य पोषक तत्व कम छ। मल किन्नु अघि माटो जाँच गराउनुहोस्।"));
    if(tips.length)h+=`<h3>${t("What to do","के गर्ने")}</h3><ul>${tips.map(x=>`<li>${x}</li>`).join("")}</ul>`;
    h+=`<p class="note">${t("Sulphur, calcium and magnesium are not in this map; a soil lab can test them.","सल्फर, क्याल्सियम र म्याग्नेसियम यस नक्सामा छैनन्; प्रयोगशालामा जाँच गराउन सकिन्छ।")}</p>`;
  }else{
    h=emptyState(
      t("Soil profile unavailable","माटोको विवरण उपलब्ध छैन"),
      t("No usable mapped soil profile was returned for this point. You can enter values from a recent soil-test report; missing values are not estimated here.","यो स्थानका लागि प्रयोग गर्न मिल्ने माटोको विवरण उपलब्ध भएन। हालैको माटो जाँच रिपोर्टका मानहरू हाल्नुहोस्; नभएका मान अनुमान गरिँदैन।"),
      "NARC Digital Soil Map · ISRIC SoilGrids"
    );
    const m=moisture();
    if(m!==null)h+=`<div class="grid">${tile(t("Soil moisture now","अहिलेको चिस्यान"),f(100*m,0)+" %",t("weather-model estimate, by volume","मौसम मोडेलको अनुमान"))}</div>`;
  }
  $("soil").innerHTML=h+manualForm();
  $("useManual").onclick=()=>{
    const v=k=>parseFloat($("m_"+k).value);
    const x={ph:v("ph"),organic_matter:v("om"),total_nitrogen:v("n"),p2o5:v("p"),potassium:v("k"),sand:v("sand"),clay:v("clay")};
    const p=Engine.parseSoil(x);
    if(!p||!(p.sand>=0&&p.clay>=0)){localizedText("mErr","Enter valid pH, sand and clay values; sand + clay must not exceed 100%.","मान्य pH, बालुवा र चिम्टे माटोका मान हाल्नुहोस्; बालुवा + चिम्टे माटो १००% भन्दा बढी हुनुहुँदैन।");return}
    D.soil={...p,district:D.soil?.district,palika:D.soil?.palika,province:D.soil?.province};D.source="manual";render();
  };
}
/* mean modelled moisture of the upper 27 cm at the current hour */
function moisture(){
  const w=D.wx;if(!w?.hourly||!w.current)return null;
  const i=w.hourly.time.indexOf(w.current.time.slice(0,13)+":00");if(i<0)return null;
  const h=w.hourly,a=h.soil_moisture_3_to_9cm?.[i],b=h.soil_moisture_9_to_27cm?.[i];
  return a==null||b==null?null:(a*6+b*18)/24;
}
function days(forIrrigation=false){
  const d=D.wx?.daily;if(!Array.isArray(d?.time)||!D.wx?.current?.time)return null;
  const list=d.time.map((x,i)=>({date:x,rain:d.precipitation_sum[i],et0:d.et0_fao_evapotranspiration[i],prob:d.precipitation_probability_max[i],hi:d.temperature_2m_max[i],lo:d.temperature_2m_min[i]}));
  const today=d.time.indexOf(D.wx.current.time.slice(0,10));
  if(today<0||(forIrrigation&&list.some(x=>x.rain==null||x.et0==null)))return null;
  return{list,today};
}
function renderWeather(){
  const d=days(),currentWeather=D.wx?.current;let h="";
  if(currentWeather){
    const c=currentWeather;
    const metForecast=D.weatherSource==="MET Norway Locationforecast";
    h+=`<div class="grid">${tile(t(metForecast?"Temperature at forecast time":"Temperature now",metForecast?"पूर्वानुमानको तापक्रम":"अहिलेको तापक्रम"),f(c.temperature_2m)+" °C")}${tile(t(metForecast?"Forecast humidity":"Humidity",metForecast?"पूर्वानुमानको आर्द्रता":"आर्द्रता"),f(c.relative_humidity_2m,0)+" %")}${tile(t("Current precipitation","अहिलेको वर्षा"),f(c.precipitation)+" mm",t("reported at this observation time","यो अवलोकन समयमा प्राप्त"))}${tile(t("Elevation","उचाइ"),f(D.elev,0)+" m")}</div>`;
  }else h+=emptyState(
    t("Current weather unavailable","हालको मौसम उपलब्ध छैन"),
    t("Current conditions and a short-range forecast were not returned. Available climate history is shown below when available.","हालको अवस्था र छोटो अवधिको पूर्वानुमान प्राप्त भएन। उपलब्ध भएमा जलवायु इतिहास तल देखाइएको छ।"),
    "Open-Meteo · MET Norway"
  );
  if(d)h+=`<h3>${t("Next 7 days","आगामी ७ दिन")}</h3><div class="grid">`+
    d.list.slice(d.today,d.today+7).map(x=>tile(esc(dateLabel(x.date)),`${f(x.lo,0)}–${f(x.hi,0)} °C`,`${f(x.rain)} mm · ${x.prob??"–"}%`)).join("")+"</div>";
  else if(currentWeather)h+=emptyState(
    t("7-day forecast unavailable","७ दिनको पूर्वानुमान उपलब्ध छैन"),
    t("Forecast data could not be assembled for this location. Retry to request the providers again.","यस स्थानका लागि पूर्वानुमान तयार हुन सकेन। स्रोतमा फेरि अनुरोध गर्न पुनः प्रयास गर्नुहोस्।"),
    "Open-Meteo · MET Norway"
  );
  if(D.clim){
    const maxRain=Math.max(0,...D.clim.map(m=>m.rain));
    const bars=D.clim.map((m,i)=>{
      const height=maxRain>0?Math.max(0,Math.round(m.rain/maxRain*100)):0;
      return`<div class="rain-column" role="img" aria-label="${esc(`${month(i)}: ${f(m.rain,0)} mm`)}" title="${esc(`${month(i)}: ${f(m.rain,0)} mm`)}"><span class="rain-bar" style="height:${height}%"></span><small>${month(i)}</small></div>`;
    }).join("");
    h+=`<h3>${t("Local climate normals","स्थानीय जलवायु औसत")} · ${esc(D.climatePeriod||"")}</h3><div class="rain-chart" role="group" aria-label="${t("Monthly typical rainfall","महिनावारी सामान्य वर्षा")}">${bars}</div><div class="grid">${D.clim.map((m,i)=>tile(month(i),f(m.t)+" °C",`${f(m.rain,0)} mm · ${f(m.rh,0)}% RH`)).join("")}</div>`;
  }else h+=emptyState(
    t("Climate normals unavailable","जलवायु औसत उपलब्ध छैन"),
    t("No usable monthly history was returned. The short-range forecast is reported separately and is not used as a substitute.","प्रयोग गर्न मिल्ने महिनावारी इतिहास प्राप्त भएन। छोटो अवधिको पूर्वानुमान छुट्टै देखाइन्छ र यसको सट्टा प्रयोग गरिँदैन।"),
    "Open-Meteo archive · NASA POWER"
  );
  if(D.weatherSource||D.climateSource)h+=`<p class="note">${t("Weather source","मौसम स्रोत")}: ${esc(D.weatherSource||"–")} · ${t("Climate source","जलवायु स्रोत")}: ${esc(D.climateSource||"–")}</p>`;
  $("weather").innerHTML=h;
}
const VERDICT={good:["Suitable","उपयुक्त"],care:["Possible, with care","ध्यान दिए सम्भव"],no:["Not suitable","उपयुक्त छैन"]};
const ready=()=>D.soil&&Number.isFinite(D.soil.sand)&&Number.isFinite(D.soil.clay)&&D.clim&&D.elev!==null;
const need=()=>t("Crop guidance needs usable soil pH and texture, local climate normals and elevation. Check the soil and weather cards for missing inputs.","बाली सल्लाहका लागि माटोको pH र बनोट, स्थानीय जलवायु औसत र उचाइ चाहिन्छ। नपुगेका तथ्याङ्कका लागि माटो र मौसम कार्ड हेर्नुहोस्।");
const LABEL={temp:["Season temperature","सिजनको तापक्रम","°C"],rain:["Season rainfall","सिजनको वर्षा","mm"],ph:["Soil pH","माटोको pH",""],tex:["Soil texture","माटोको बनोट",""],alt:["Elevation","उचाइ","m"]};
function detail(a){
  const rows=a.factors.map(x=>{
    const[en,np,u]=LABEL[x.key],val=typeof x.value==="number"?f(x.value,x.key==="ph"||x.key==="temp"?1:0):x.key==="tex"?textureName(x.value):x.value;
    const want=x.need?` (${x.key==="alt"?t("limit","सीमा")+" "+x.need[1]:t("best","उत्तम")+" "+x.need[0]+"–"+x.need[1]} ${u})`:"";
    const c=x.score>=75?"good":x.score>=50?"care":"no";
    return`<li><span class="${c}">●</span> ${t(en,np)}: <b>${esc(val)} ${u}</b>${want}</li>`}).join("");
  const s=a.season;
  let h=`<p class="note">${a.crop.perennial?t("Perennial crop: judged on the whole year.","बहुवर्षीय बाली।"):t(`Usual sowing: ${month(s.start-1)}, about ${s.len} months in the field.`,`सामान्य रोप्ने समय: ${month(s.start-1)}, करिब ${s.len} महिना।`)}</p><ul>${rows}</ul>`;
  if(s.rain<a.crop.r[1])h+=`<p class="care">${t(`Rain is about ${f(a.crop.r[1]-s.rain,0)} mm below the ideal, so plan irrigation.`,`वर्षा आदर्शभन्दा करिब ${f(a.crop.r[1]-s.rain,0)} mm कम छ; सिँचाइ चाहिन्छ।`)}</p>`;
  if(a.frost)h+=`<p class="care">${t("Frost or near-freezing nights are likely in part of this season.","यस सिजनमा तुसारो पर्न सक्छ।")}</p>`;
  if(s.rh>=80)h+=`<p class="care">${t("Humid season: watch for fungal disease.","आर्द्र मौसम: ढुसीजन्य रोगमा ध्यान दिनुहोस्।")}</p>`;
  return h;
}
function harvestWeather(a){
  if(a.crop.perennial)return`<div class="harvest-outlook"><b>${t("Harvest weather","बाली काट्ने समयको मौसम")}</b><p>${t("This is a perennial crop with repeated harvests, so there is no single harvest month to forecast.","यो बहुवर्षीय बाली हो र पटक-पटक टिपिन्छ, त्यसैले एउटै कटानी महिना हुँदैन।")}</p></div>`;
  const entered=$("sown").value,usesPlantingDate=!!entered&&current()?.id===a.crop.id;
  const harvestMonth=(a.season.start-1+a.season.len)%12;
  let forecastDate=null;
  if(usesPlantingDate){
    const [year,monthIndex,day]=entered.split("-").map(Number);
    forecastDate=new Date(year,monthIndex-1,day,12);
    const plantingDay=forecastDate.getDate();
    forecastDate.setDate(1);
    forecastDate.setMonth(forecastDate.getMonth()+a.season.len);
    forecastDate.setDate(Math.min(plantingDay,new Date(forecastDate.getFullYear(),forecastDate.getMonth()+1,0).getDate()));
  }
  const iso=forecastDate&&`${forecastDate.getFullYear()}-${String(forecastDate.getMonth()+1).padStart(2,"0")}-${String(forecastDate.getDate()).padStart(2,"0")}`;
  const d=usesPlantingDate?days():null;
  const forecast=iso&&d&&d.list.find((x,i)=>i>=d.today&&i<d.today+7&&x.date===iso);
  const normal=D.clim?.[forecastDate?forecastDate.getMonth():harvestMonth];
  const harvestDateLabel=forecastDate&&`${forecastDate.getDate()} ${month(forecastDate.getMonth())} ${forecastDate.getFullYear()}`;
  let h=`<div class="harvest-outlook"><b>${t("Harvest weather","बाली काट्ने समयको मौसम")}</b>`;
  h+=forecastDate
    ?`<p>${t(`Estimated harvest date: ${harvestDateLabel}. Based on your planting date and the crop's approximate field duration.`,`अनुमानित कटानी मिति: ${harvestDateLabel}। तपाईंले दिएको रोपाइँ मिति र बालीको अनुमानित अवधि अनुसार।`)}</p>`
    :`<p>${t(`Estimated harvest month: ${month(harvestMonth)}. Based on the usual sowing calendar and approximate field duration.`,`अनुमानित कटानी महिना: ${month(harvestMonth)}। सामान्य रोपाइँ समय र खेतमा रहने अनुमानित अवधिमा आधारित।`)}</p>`;
  if(forecast){
    h+=`<p class="harvest-rain">${t("7-day weather forecast","७ दिनको मौसम पूर्वानुमान")}: <b>${f(forecast.rain,0)} mm</b> ${t("rain","वर्षा")}${forecast.prob==null?"":` · ${forecast.prob}% ${t("chance","सम्भावना")}`}</p><p class="note">${t("Short-range forecast for the estimated harvest date.","अनुमानित कटानी मितिको छोटो अवधिको पूर्वानुमान।")}</p>`;
  }else if(normal){
    h+=`<p class="harvest-rain">${t("Typical rainfall in","सामान्य वर्षा")} ${month(forecastDate?forecastDate.getMonth():harvestMonth)}: <b>${f(normal.rain,0)} mm</b> · ${f(normal.t,0)}°C · ${f(normal.rh,0)}% RH</p><p class="note">${t("Long-term climate average for the harvest month, not a daily forecast. Check the 7-day forecast close to harvest.","कटानी महिनाको दीर्घकालीन औसत, दैनिक पूर्वानुमान होइन। कटानी नजिकिँदा ७ दिनको पूर्वानुमान हेर्नुहोस्।")}</p>`;
  }else{
    h+=`<p class="note">${t("Harvest-month climate data is unavailable for this location.","यस स्थानको कटानी महिनाको जलवायु तथ्याङ्क उपलब्ध छैन।")}</p>`;
  }
  return h+"</div>";
}
const ranked=()=>Engine.rank(CROPS,D.soil,D.clim,D.elev,$("irr").checked);
function renderBest(){
  if(!ready()){$("best").innerHTML=emptyState(t("Crop recommendations unavailable","बाली सिफारिस उपलब्ध छैन"),need(),"NARC · ISRIC SoilGrids · Open-Meteo · NASA POWER");return}
  const all=ranked(),now=new Date().getMonth()+1;
  const soon=a=>(a.season.start-now+12)%12<=2;
  const block=(title,list)=>`<h3>${title}</h3>`+(list.length?list.map(a=>`<details><summary><span>${esc(name(a.crop))}</span><b class="${a.verdict}">${t(...VERDICT[a.verdict])} · ${a.score}/100</b></summary>${detail(a)}${harvestWeather(a)}</details>`).join(""):`<p>${t("No suitable crop in this group.","यस समूहमा उपयुक्त बाली छैन।")}</p>`);
  const ok=all.filter(a=>a.verdict!=="no");
  $("best").innerHTML=block(t("Sow now or within 2 months","अहिले वा २ महिनाभित्र रोप्न मिल्ने"),ok.filter(a=>!a.crop.perennial&&soon(a)).slice(0,5))+
    block(t("Later in the year and perennials","वर्षको अन्य समय र बहुवर्षीय"),ok.filter(a=>a.crop.perennial||!soon(a)).slice(0,6))+
    `<p class="note">${t("Score is set by the weakest factor. It does not cover market price, pests, slope or drainage.","अंक सबैभन्दा कमजोर पक्षले तय गर्छ। बजार भाउ, किरा, भिरालोपन र निकास समावेश छैन।")}</p>`;
}
function current(){return CROPS.find(c=>c.id===$("crop").value)}
function renderSuit(){
  if(!ready()){$("suit").innerHTML=`<p class="inline-notice">${need()}</p>`;return}
  const all=ranked(),a=all.find(x=>x.crop.id===current().id);
  let h=`<div class="verdict ${a.verdict}">${esc(name(a.crop))}: ${t(...VERDICT[a.verdict])} (${a.score}/100)</div>${detail(a)}${harvestWeather(a)}`;
  if(a.verdict!=="good"){
    const alt=all.filter(x=>x.verdict==="good"&&x.crop.id!==a.crop.id);
    const same=alt.filter(x=>{const g=Math.abs(x.season.start-a.season.start);return Math.min(g,12-g)<=2});
    const pick=(same.length?same:alt).slice(0,3);
    h+=`<h3>${t("Better choices","राम्रा विकल्प")}</h3>`+(pick.length?`<ul>${pick.map(x=>`<li><b>${esc(name(x.crop))}</b> (${x.score}/100), ${t("sow","रोप्ने")} ${month(x.season.start-1)}</li>`).join("")}</ul>`:`<p>${t("None of the listed crops is clearly better. Ask your local agriculture office.","सूचीका अन्य बाली पनि राम्रा देखिएनन्। कृषि कार्यालयमा सोध्नुहोस्।")}</p>`);
  }
  $("suit").innerHTML=h;
}
function renderWater(){
  const box=$("water"),c=current(),d=days(true);
  const say=m=>box.innerHTML=`<p class="inline-notice">${m}</p>`;
  if(!D.soil)return say(need());
  if(D.soil.om===null)return say(t("A reliable irrigation estimate needs soil organic-matter content, which is not available from this soil source. Enter it from a recent soil-test report; no assumed value is used.","भरपर्दो सिँचाइ अनुमानका लागि माटोको प्राङ्गारिक पदार्थ चाहिन्छ, तर यो स्रोतमा उपलब्ध छैन। हालैको माटो जाँच रिपोर्टबाट मान हाल्नुहोस्; अनुमानित मान प्रयोग गरिएको छैन।"));
  if(!d){
    if(D.wx?.daily&&D.wx.daily.et0_fao_evapotranspiration?.some(v=>v==null))
      return say(t("The available forecast does not include reference evapotranspiration (ET₀), so a responsible irrigation amount cannot be calculated. Check the field soil and try again when the primary forecast is available.","उपलब्ध पूर्वानुमानमा सन्दर्भ वाष्पोत्सर्जन (ET₀) छैन, त्यसैले सिँचाइको मात्रा सुरक्षित रूपमा निकाल्न सकिँदैन। खेतको माटो जाँच्नुहोस् र मुख्य पूर्वानुमान उपलब्ध हुँदा फेरि प्रयास गर्नुहोस्।"));
    if(D.wx?.daily&&D.wx.daily.precipitation_sum?.some(v=>v==null))
      return say(t("Rainfall data is incomplete, so irrigation advice is withheld rather than assuming no rain.","वर्षाको तथ्याङ्क अपूरो छ, त्यसैले वर्षा छैन भनी अनुमान गर्नुको सट्टा सिँचाइ सल्लाह दिइएको छैन।"));
    return say(need());
  }
  if(!c.kc)return say(t("No FAO-56 water figures are loaded for this crop, so no irrigation advice is given.","यस बालीको सिँचाइ सल्लाह उपलब्ध छैन।"));
  const r=Engine.irrigation(c,D.soil,d.list,d.today,{stage:+$("stage").value,last:$("last").value||null,feel:$("feel").value,theta:moisture()});
  if(!r)return say(t("Enter the last irrigation date or do the squeeze test.","अन्तिम सिँचाइ मिति वा माटो निचोरेर हेरेको नतिजा दिनुहोस्।"));
  const litres=m2=>Math.round(r.gross*m2/100)*100;
  let h;
  if(r.action==="irrigate")h=`<div class="verdict water-now">${t("Irrigation recommended today","आज सिँचाइ गर्न सिफारिस")}</div><p>${t("Apply about","करिब")} <b>${f(r.gross,0)} mm</b>: ${litres(508.72).toLocaleString()} ${t("litres per ropani","लिटर प्रति रोपनी")}, ${litres(338.63).toLocaleString()} ${t("litres per kattha","लिटर प्रति कट्ठा")}. ${t("This allows for 40% loss in furrow or flood watering.","कुलो सिँचाइमा हुने ४०% क्षति जोडिएको छ।")}</p>`;
  else if(r.action==="wait")h=`<div class="verdict care">${t("Wait: useful rain is forecast","पर्खनुहोस्: वर्षाको सम्भावना छ")}</div><p>${t(`About ${f(r.rain3,0)} mm of usable rain is expected within 3 days. Check again tomorrow.`,`३ दिनभित्र करिब ${f(r.rain3,0)} mm उपयोगी वर्षा हुन सक्छ। भोलि फेरि हेर्नुहोस्।`)}</p>`;
  else h=`<div class="verdict good">${t("No water needed today","आज पानी आवश्यक छैन")}</div><p>${r.inDays?t(`Likely needed in about ${r.inDays} day(s).`,`करिब ${r.inDays} दिनपछि चाहिन सक्छ।`):t("Enough for the next 7 days on current forecast.","पूर्वानुमान अनुसार ७ दिन पुग्छ।")}</p>`;
  if(c.paddy)h+=`<p class="care">${t("Transplanted rice: this assumes unflooded soil. If you keep standing water, go by the water depth in the field.","धान: खेतमा पानी जमाउनुहुन्छ भने पानीको गहिराइ हेरेर निर्णय गर्नुहोस्।")}</p>`;
  const basis={feel:t("your squeeze test","तपाईंको माटो जाँच"),last:t("your irrigation date plus rain and evaporation since","सिँचाइ मिति, वर्षा र वाष्पीकरण"),model:t("modelled soil moisture (least reliable: do the squeeze test)","मोडेलको चिस्यान (कम भरपर्दो: माटो निचोरेर हेर्नुहोस्)")}[r.basis];
  h+=`<details><summary>${t("How this was worked out","कसरी निकालियो")}</summary><ul><li>${t("Based on","आधार")}: ${basis}</li><li>${t("Water used from root zone","जराबाट खर्च भएको पानी")}: ${f(r.D,0)} mm; ${t("water when it reaches","सिँचाइ सीमा")} ${f(r.raw,0)} mm</li><li>${t("Crop water use today","आज बालीको पानी खपत")}: ${f(r.etc)} mm (Kc ${f(r.kc,2)})</li><li>${t("Root depth","जराको गहिराइ")}: ${f(r.zr,2)} m</li></ul></details>`;
  box.innerHTML=h;
}

function options(sel,list){const v=$(sel).value;$(sel).innerHTML=list.map(([k,l])=>`<option value="${k}">${esc(l)}</option>`).join("");if(list.some(x=>x[0]===v))$(sel).value=v}
function labels(){
  document.documentElement.lang=ne?"ne":"en";
  document.title=t("SmartAgros — Field insights for Nepal","SmartAgros — नेपालका लागि खेत जानकारी");
  document.querySelectorAll("[data-i]").forEach(e=>e.textContent=e.dataset.i.split("|")[ne?1:0]);
  document.querySelectorAll("[data-placeholder]").forEach(e=>e.placeholder=e.dataset.placeholder.split("|")[ne?1:0]);
  Object.entries(localizedMessages).forEach(([id,message])=>{if(message)$(id).textContent=message[ne?1:0]});
  $("lang").textContent=ne?"English":"नेपाली";
  $("lang").setAttribute("aria-label",t("Switch to Nepali","अङ्ग्रेजीमा बदल्नुहोस्"));
  $("area").setAttribute("aria-label",t("Field area","खेतको क्षेत्रफल"));
  $("areaUnit").setAttribute("aria-label",t("Area unit","क्षेत्रफलको एकाइ"));
  options("crop",CROPS.map(c=>[c.id,name(c)]));
  options("areaUnit",[["ropani",t("ropani","रोपनी")],["kattha",t("kattha","कट्ठा")],["hectare",t("hectare","हेक्टर")]]);
  options("stage",[["0",t("Just sown / planted","भर्खर रोपेको")],["1",t("Growing leaves","बढ्दै गरेको")],["2",t("Flowering / grain or tuber forming","फूल / दाना लाग्ने")],["3",t("Ripening","पाक्ने बेला")]]);
  options("feel",[["",t("Not checked","जाँचेको छैन")],["dry",t("Crumbles, will not hold a ball","झर्छ, डल्लो बन्दैन")],["moist",t("Holds a ball","डल्लो बन्छ")],["wet",t("Wet, water shows on hand","हात भिज्छ")]]);
  $("foot").innerHTML=`<p><b>SmartAgros</b> · ${t("Guidance only. Confirm big decisions with your local Krishi Gyan Kendra or agriculture office.","यो मार्गदर्शन मात्र हो। ठूला निर्णय अघि कृषि ज्ञान केन्द्रसँग सल्लाह लिनुहोस्।")}</p><p>${t("Data:","तथ्याङ्क:")} <a href="https://soil.narc.gov.np/">NARC Digital Soil Map</a> · <a href="https://www.isric.org/explore/soilgrids">ISRIC SoilGrids</a> · <a href="https://open-meteo.com/">Open-Meteo</a> (CC BY 4.0) · <a href="https://api.met.no/">MET Norway</a> · <a href="https://power.larc.nasa.gov/">NASA POWER</a> · FAO EcoCrop · <a href="https://fao.org/docrep/x0490e/x0490e0b.htm">FAO-56</a> · Saxton &amp; Rawls 2006 · © OpenStreetMap</p>`;
  document.dispatchEvent(new CustomEvent("smartagros:language",{detail:{language:ne?"ne":"en"}}));
}
$("lang").onclick=()=>{ne=!ne;try{localStorage.setItem("smartagros-language",ne?"ne":"en")}catch{}labels();if(D)render();else if(!$("out").hidden)renderOverview()};
$("go").onclick=analyse;
$("crop").onchange=()=>{if(D){renderOverview();renderBest();renderSuit();renderWater()}};
["fieldName","area","areaUnit"].forEach(id=>$(id).addEventListener(id==="fieldName"||id==="area"?"input":"change",()=>D&&renderOverview()));
$("out").addEventListener("click",e=>{const retry=e.target.closest("[data-retry]");if(retry&&!retry.disabled)analyse()});
["stage","last","feel"].forEach(id=>$(id).onchange=()=>D&&renderWater());
$("sown").onchange=()=>D&&(renderBest(),renderSuit());
$("irr").onchange=()=>D&&(renderOverview(),renderBest(),renderSuit());
function coordinatesChanged(){
  const lat=parseFloat($("lat").value),lon=parseFloat($("lon").value);
  if(Number.isFinite(lat)&&Number.isFinite(lon)&&lat>=26.3&&lat<=30.5&&lon>=80&&lon<=88.25)setPoint(lat,lon);
  else clear();
}
["lat","lon"].forEach(id=>$(id).onchange=coordinatesChanged);
$("gps").onclick=()=>navigator.geolocation?navigator.geolocation.getCurrentPosition(p=>setPoint(p.coords.latitude,p.coords.longitude),()=>setStatus("Location not available. Tap the map instead.","स्थान पाइएन। नक्सामा थिच्नुहोस्।","status-error")):setStatus("GPS is unavailable in this browser.","यो ब्राउजरमा GPS उपलब्ध छैन।","status-error");
$("find").onclick=async()=>{
  const q=$("q").value.trim();if(!q)return;
  try{
    const j=await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&countryCode=NP`);
    const hits=j.results||[];
    if(hits.length){delete localizedMessages.hits;$("hits").innerHTML=hits.map((h,i)=>`<button data-n="${i}">${esc(h.name)}${h.admin3?", "+esc(h.admin3):""}</button>`).join("")}
    else localizedText("hits","Place not found. Tap the map instead.","ठाउँ भेटिएन। नक्सामा थिच्नुहोस्।");
    $("hits").querySelectorAll("button").forEach(b=>b.onclick=()=>{const h=hits[+b.dataset.n];setPoint(h.latitude,h.longitude);$("hits").innerHTML=""});
  }catch{localizedText("hits","Search unavailable.","खोज उपलब्ध छैन।")}
};
$("q").onkeydown=e=>{if(e.key==="Enter")$("find").click()};
$("last").max=new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Kathmandu"});
labels();
if(window.L){
  const p=[+$("lat").value,+$("lon").value];
  map=L.map("map").setView(p,8);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:"© OpenStreetMap contributors",maxZoom:18}).addTo(map);
  marker=L.marker(p,{draggable:true}).addTo(map);
  marker.on("dragend",e=>{const point=e.target.getLatLng();setPoint(point.lat,point.lng)});
  map.on("click",e=>setPoint(e.latlng.lat,e.latlng.lng));
}else localizedText("map","Map could not load. Type latitude and longitude below.","नक्सा खुल्न सकेन। तल अक्षांश र देशान्तर लेख्नुहोस्।");
})();
