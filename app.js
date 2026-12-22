(()=>{
const $=id=>document.getElementById(id);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>"&#"+c.charCodeAt(0)+";");
let ne=false,D=null,map,marker,run=0,localizedMessages={};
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
  let j;
  try{j=await getJSON(`api/soil?lat=${lat}&lon=${lon}`)}
  catch{j=await getJSON(`https://soil.narc.gov.np/soil/api/?lat=${lat}&lon=${lon}`)}
  return Engine.parseSoil(j);
}
const OM="https://api.open-meteo.com/v1/forecast";
function forecastAt(lat,lon){
  return getJSON(`${OM}?latitude=${lat}&longitude=${lon}&timezone=Asia%2FKathmandu&past_days=30&forecast_days=7`+
  "&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,et0_fao_evapotranspiration"+
  "&current=temperature_2m,relative_humidity_2m,precipitation"+
  "&hourly=soil_moisture_0_to_1cm,soil_moisture_3_to_9cm,soil_moisture_9_to_27cm,soil_moisture_27_to_81cm");
}
async function climateAt(lat,lon){
  const year=new Date().getFullYear(),key=`clim:${year}:${lat.toFixed(2)},${lon.toFixed(2)}`;
  try{const c=JSON.parse(localStorage.getItem(key));if(c)return c}catch{}
  const j=await getJSON(`https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${year-10}-01-01&end_date=${year-1}-12-31&timezone=Asia%2FKathmandu&daily=temperature_2m_mean,temperature_2m_min,temperature_2m_max,relative_humidity_2m_mean,precipitation_sum`);
  const n=Engine.normals(j.daily);
  try{localStorage.setItem(key,JSON.stringify(n))}catch{}
  return n;
}

function setPoint(lat,lon){
  $("lat").value=(+lat).toFixed(4);$("lon").value=(+lon).toFixed(4);
  if(map){marker.setLatLng([lat,lon]);map.setView([lat,lon],Math.max(map.getZoom(),11))}
  clear();
}
function clear(){run++;D=null;$("out").hidden=true;$("status").className="";localizedMessages.status=null;$("status").textContent=""}

async function analyse(){
  const lat=parseFloat($("lat").value),lon=parseFloat($("lon").value);
  const st=$("status"),go=$("go");clear();const mine=run;
  if(!(lat>=26.3&&lat<=30.5&&lon>=80&&lon<=88.25)){st.className="err";localizedText("status","Please choose a point inside Nepal.","कृपया नेपालभित्रको स्थान छान्नुहोस्।");return}
  st.className="";localizedText("status","Getting soil and weather data…","माटो र मौसमको तथ्याङ्क ल्याउँदै…");go.disabled=true;go.setAttribute("aria-busy","true");
  const[s,w,c]=await Promise.allSettled([soilAt(lat,lon),forecastAt(lat,lon),climateAt(lat,lon)]);
  go.disabled=false;go.removeAttribute("aria-busy");
  if(mine!==run)return;
  const soil=s.status==="fulfilled"?s.value:null;
  const wx=w.status==="fulfilled"?w.value:null,clim=c.status==="fulfilled"?c.value:null;
  D={lat,lon,soil,wx,clim,elev:wx?wx.elevation:null,source:soil?"narc":null};
  const bad=[];
  if(s.status==="rejected")bad.push(["NARC soil data could not be retrieved. The service may be unavailable or block browser access. Try again later or use your soil test report below.","NARC माटोको तथ्याङ्क लिन सकिएन। सेवा उपलब्ध नहुन सक्छ वा ब्राउजर पहुँच रोकिएको हुन सक्छ। पछि फेरि प्रयास गर्नुहोस् वा तल माटो जाँचको नतिजा हाल्नुहोस्।"]);
  else if(!soil)bad.push(["NARC returned no usable soil result for this point. Try a nearby point or use your soil test report below.","NARC बाट यस स्थानका लागि प्रयोग गर्न मिल्ने माटोको नतिजा आएन। नजिकको स्थान छान्नुहोस् वा तल माटो जाँचको नतिजा हाल्नुहोस्।"]);
  if(!wx)bad.push(["Weather forecast unavailable.","मौसम पूर्वानुमान उपलब्ध भएन।"]);
  if(!clim)bad.push(["10-year climate data unavailable.","१० वर्षे जलवायु तथ्याङ्क उपलब्ध भएन।"]);
  st.className=bad.length?"err":"";
  if(bad.length)localizedText("status",bad.map(x=>x[0]).join(" "),bad.map(x=>x[1]).join(" "));
  else{delete localizedMessages.status;st.textContent=""}
  $("out").hidden=false;render();
}

function render(){
  if(!D)return;
  renderSoil();renderWeather();renderBest();renderSuit();renderWater();
}
const tile=(label,value,sub="",cls="")=>`<div class="tile"><small>${label}</small><b>${value}</b><small class="${cls}">${sub}</small></div>`;
const manualForm=()=>`<details${D.soil?"":" open"}><summary>${t("I have a soil test report: use my values","मसँग माटो जाँच रिपोर्ट छ: मेरा मान प्रयोग गर्ने")}</summary><div class="row">${
  [["ph","pH","pH"],["om","Organic matter (OM)","प्राङ्गारिक पदार्थ (OM)"],["n","Nitrogen (N)","नाइट्रोजन (N)"],["p","Phosphorus (P₂O₅)","फस्फोरस (P₂O₅)"],["k","Potassium (K₂O)","पोटास (K₂O)"],["sand","Sand %","बालुवा %"],["clay","Clay %","चिम्टे माटो %"]].map(([k,en,np])=>`<label>${t(en,np)}<input type="number" step="any" id="m_${k}" style="width:110px" value="${D.soil?.[k]??""}"></label>`).join("")
}<button id="useManual">${t("Use these","प्रयोग गर्ने")}</button></div><p id="mErr" class="err"></p></details>`;

function renderSoil(){
  const s=D.soil;
  let h="";
  if(s){
    const tx=Engine.texture(s.sand,s.silt,s.clay),w=Engine.water(s.sand,s.clay,s.om);
    const r=(k,v)=>{const x=Engine.rate(k,v);return x?t(x,RATING[x]):""};
    const cls=(k,v)=>Engine.rate(k,v)==="Low"?"no":"good";
    const m=moisture();
    h+=`<p>${esc([s.palika,s.district,s.province].filter(Boolean).join(", "))} ${s.parent?"· "+t("Parent soil","पैतृक माटो")+": "+esc(s.parent):""}<br><span class="note">${D.source==="narc"?t("Source: NARC Digital Soil Map. These are map estimates, not a test of your own field.","स्रोत: NARC डिजिटल माटो नक्सा। यो नक्साको अनुमान हो, तपाईंकै खेतको जाँच होइन।"):t("Source: values you entered.","स्रोत: तपाईंले हालेका मान।")}</span></p><div class="grid">`+
      tile("pH",f(s.ph),t(Engine.phClass(s.ph),PH_LABELS[Engine.phClass(s.ph)]||Engine.phClass(s.ph)))+
      tile(t("Nitrogen (N)","नाइट्रोजन (N)"),f(s.n,2)+" %",r("n",s.n),cls("n",s.n))+
      tile(t("Phosphorus (P₂O₅)","फस्फोरस (P₂O₅)"),f(s.p,0)+" kg/ha",r("p",s.p),cls("p",s.p))+
      tile(t("Potassium (K₂O)","पोटास (K₂O)"),f(s.k,0)+" kg/ha",r("k",s.k),cls("k",s.k))+
      tile(t("Organic matter","प्राङ्गारिक पदार्थ"),f(s.om,2)+" %",r("om",s.om),cls("om",s.om))+
      tile(t("Zinc","जिंक"),f(s.zn,2)+" ppm")+tile(t("Boron","बोरोन"),f(s.b,2)+" ppm")+
      tile(t("Texture","माटोको बनोट"),textureName(tx),`${f(s.sand,0)}% ${t("sand","बालुवा")} · ${f(s.silt,0)}% ${t("silt","सिल्ट")} · ${f(s.clay,0)}% ${t("clay","चिम्टे माटो")}`)+
      tile(t("Water the soil can hold","माटोले थाम्ने पानी"),f(1000*(w.fc-w.wp),0)+" mm/m",t("estimated from texture","बनोटबाट अनुमान"))+
      tile(t("Soil moisture now","अहिलेको चिस्यान"),m===null?"–":f(100*m,0)+" %",t("weather-model estimate, by volume","मौसम मोडेलको अनुमान"))+"</div>";
    const tips=[];
    if(s.ph<5.5)tips.push(t("Soil is acidic. Ask a soil lab how much agricultural lime to apply.","माटो अम्लीय छ। कृषि चुन कति हाल्ने भनी माटो प्रयोगशालामा सोध्नुहोस्।"));
    if(Engine.rate("om",s.om)==="Low")tips.push(t("Organic matter is low. Add well-rotted compost or farmyard manure, or grow a green manure.","प्राङ्गारिक पदार्थ कम छ। पाकेको कम्पोस्ट वा गोठेमल हाल्नुहोस्।"));
    if(["n","p","k"].some(k=>Engine.rate(k,s[k])==="Low"))tips.push(t("At least one main nutrient is low. Get a soil test before buying fertiliser.","मुख्य पोषक तत्व कम छ। मल किन्नु अघि माटो जाँच गराउनुहोस्।"));
    if(tips.length)h+=`<h3>${t("What to do","के गर्ने")}</h3><ul>${tips.map(x=>`<li>${x}</li>`).join("")}</ul>`;
    h+=`<p class="note">${t("Sulphur, calcium and magnesium are not in this map; a soil lab can test them.","सल्फर, क्याल्सियम र म्याग्नेसियम यस नक्सामा छैनन्; प्रयोगशालामा जाँच गराउन सकिन्छ।")}</p>`;
  }else h=`<p>${t("No soil data yet.","माटो तथ्याङ्क छैन।")}</p>`;
  $("soil").innerHTML=h+manualForm();
  $("useManual").onclick=()=>{
    const v=k=>parseFloat($("m_"+k).value);
    const x={ph:v("ph"),organic_matter:v("om"),total_nitrogen:v("n"),p2o5:v("p"),potassium:v("k"),sand:v("sand"),clay:v("clay")};
    const p=Engine.parseSoil(x);
    if(!p||!(p.sand>=0&&p.clay>=0)){$("mErr").textContent=t("pH, sand % and clay % are required, and sand + clay cannot exceed 100.","pH, बालुवा % र चिम्टे % आवश्यक छ।");return}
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
function days(){
  const d=D.wx?.daily;if(!d)return null;
  const list=d.time.map((x,i)=>({date:x,rain:d.precipitation_sum[i],et0:d.et0_fao_evapotranspiration[i],prob:d.precipitation_probability_max[i],hi:d.temperature_2m_max[i],lo:d.temperature_2m_min[i]}));
  const today=d.time.indexOf(D.wx.current.time.slice(0,10));
  if(today<0||list.some(x=>x.rain==null||x.et0==null))return null;
  return{list,today};
}
function renderWeather(){
  const d=days();let h="";
  if(d){
    const c=D.wx.current;
    h+=`<div class="grid">${tile(t("Temperature now","अहिलेको तापक्रम"),f(c.temperature_2m)+" °C")}${tile(t("Humidity","आर्द्रता"),f(c.relative_humidity_2m,0)+" %")}${tile(t("Elevation","उचाइ"),f(D.elev,0)+" m")}</div><h3>${t("Next 7 days","आगामी ७ दिन")}</h3><div class="grid">`+
    d.list.slice(d.today).map(x=>tile(esc(dateLabel(x.date)),`${f(x.lo,0)}–${f(x.hi,0)} °C`,`${f(x.rain)} mm · ${x.prob??"–"}%`)).join("")+"</div>";
  }
  if(D.clim)h+=`<details><summary>${t("Usual climate here (10-year average)","यहाँको औसत जलवायु (१० वर्ष)")}</summary><div class="grid">${D.clim.map((m,i)=>tile(month(i),f(m.t)+" °C",`${f(m.rain,0)} mm · ${f(m.rh,0)}% RH`)).join("")}</div></details>`;
  $("weather").innerHTML=h||`<p>${t("Weather unavailable.","मौसम उपलब्ध छैन।")}</p>`;
}
const VERDICT={good:["Suitable","उपयुक्त"],care:["Possible, with care","ध्यान दिए सम्भव"],no:["Not suitable","उपयुक्त छैन"]};
const ready=()=>D.soil&&D.clim&&D.elev!==null;
const need=()=>t("This needs soil, climate and elevation data. See the message above.","यसका लागि माटो, जलवायु र उचाइ तथ्याङ्क चाहिन्छ।");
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
    h+=`<p class="harvest-rain">${t("Typical rainfall in","सामान्य वर्षा")} ${month(forecastDate?forecastDate.getMonth():harvestMonth)}: <b>${f(normal.rain,0)} mm</b> · ${f(normal.t,0)}°C · ${f(normal.rh,0)}% RH</p><p class="note">${t("10-year climate average for the harvest month, not a daily forecast. Check the 7-day forecast close to harvest.","कटानी महिनाको १० वर्षे औसत, दैनिक पूर्वानुमान होइन। कटानी नजिकिँदा ७ दिनको पूर्वानुमान हेर्नुहोस्।")}</p>`;
  }else{
    h+=`<p class="note">${t("Harvest-month climate data is unavailable for this location.","यस स्थानको कटानी महिनाको जलवायु तथ्याङ्क उपलब्ध छैन।")}</p>`;
  }
  return h+"</div>";
}
const ranked=()=>Engine.rank(CROPS,D.soil,D.clim,D.elev,$("irr").checked);
function renderBest(){
  if(!ready()){$("best").innerHTML=`<p>${need()}</p>`;return}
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
  if(!ready()){$("suit").innerHTML=`<p>${need()}</p>`;return}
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
  const box=$("water"),c=current(),d=days();
  const say=m=>box.innerHTML=`<p>${m}</p>`;
  if(!D.soil||!d)return say(need());
  if(!c.kc)return say(t("No FAO-56 water figures are loaded for this crop, so no irrigation advice is given.","यस बालीको सिँचाइ सल्लाह उपलब्ध छैन।"));
  const r=Engine.irrigation(c,D.soil,d.list,d.today,{stage:+$("stage").value,last:$("last").value||null,feel:$("feel").value,theta:moisture()});
  if(!r)return say(t("Enter the last irrigation date or do the squeeze test.","अन्तिम सिँचाइ मिति वा माटो निचोरेर हेरेको नतिजा दिनुहोस्।"));
  const litres=m2=>Math.round(r.gross*m2/100)*100;
  let h;
  if(r.action==="irrigate")h=`<div class="verdict no">💧 ${t("Yes, water now","हो, अहिले पानी दिनुहोस्")}</div><p>${t("Apply about","करिब")} <b>${f(r.gross,0)} mm</b>: ${litres(508.72).toLocaleString()} ${t("litres per ropani","लिटर प्रति रोपनी")}, ${litres(338.63).toLocaleString()} ${t("litres per kattha","लिटर प्रति कट्ठा")}. ${t("This allows for 40% loss in furrow or flood watering.","कुलो सिँचाइमा हुने ४०% क्षति जोडिएको छ।")}</p>`;
  else if(r.action==="wait")h=`<div class="verdict care">⏳ ${t("Wait: useful rain is forecast","पर्खनुहोस्: वर्षाको सम्भावना छ")}</div><p>${t(`About ${f(r.rain3,0)} mm of usable rain is expected within 3 days. Check again tomorrow.`,`३ दिनभित्र करिब ${f(r.rain3,0)} mm उपयोगी वर्षा हुन सक्छ। भोलि फेरि हेर्नुहोस्।`)}</p>`;
  else h=`<div class="verdict good">✓ ${t("No water needed today","आज पानी आवश्यक छैन")}</div><p>${r.inDays?t(`Likely needed in about ${r.inDays} day(s).`,`करिब ${r.inDays} दिनपछि चाहिन सक्छ।`):t("Enough for the next 7 days on current forecast.","पूर्वानुमान अनुसार ७ दिन पुग्छ।")}</p>`;
  if(c.paddy)h+=`<p class="care">${t("Transplanted rice: this assumes unflooded soil. If you keep standing water, go by the water depth in the field.","धान: खेतमा पानी जमाउनुहुन्छ भने पानीको गहिराइ हेरेर निर्णय गर्नुहोस्।")}</p>`;
  const basis={feel:t("your squeeze test","तपाईंको माटो जाँच"),last:t("your irrigation date plus rain and evaporation since","सिँचाइ मिति, वर्षा र वाष्पीकरण"),model:t("modelled soil moisture (least reliable: do the squeeze test)","मोडेलको चिस्यान (कम भरपर्दो: माटो निचोरेर हेर्नुहोस्)")}[r.basis];
  h+=`<details><summary>${t("How this was worked out","कसरी निकालियो")}</summary><ul><li>${t("Based on","आधार")}: ${basis}</li><li>${t("Water used from root zone","जराबाट खर्च भएको पानी")}: ${f(r.D,0)} mm; ${t("water when it reaches","सिँचाइ सीमा")} ${f(r.raw,0)} mm</li><li>${t("Crop water use today","आज बालीको पानी खपत")}: ${f(r.etc)} mm (Kc ${f(r.kc,2)})</li><li>${t("Root depth","जराको गहिराइ")}: ${f(r.zr,2)} m</li></ul></details>`;
  box.innerHTML=h;
}

function options(sel,list){const v=$(sel).value;$(sel).innerHTML=list.map(([k,l])=>`<option value="${k}">${esc(l)}</option>`).join("");if(list.some(x=>x[0]===v))$(sel).value=v}
function labels(){
  document.documentElement.lang=ne?"ne":"en";
  document.title=t("Kheti Sathi — Field insights for Nepal","खेती साथी — नेपालका लागि खेत जानकारी");
  document.querySelectorAll("[data-i]").forEach(e=>e.textContent=e.dataset.i.split("|")[ne?1:0]);
  Object.entries(localizedMessages).forEach(([id,message])=>{if(message)$(id).textContent=message[ne?1:0]});
  $("lang").textContent=ne?"English":"नेपाली";
  options("crop",CROPS.map(c=>[c.id,name(c)]));
  options("stage",[["0",t("Just sown / planted","भर्खर रोपेको")],["1",t("Growing leaves","बढ्दै गरेको")],["2",t("Flowering / grain or tuber forming","फूल / दाना लाग्ने")],["3",t("Ripening","पाक्ने बेला")]]);
  options("feel",[["",t("Not checked","जाँचेको छैन")],["dry",t("Crumbles, will not hold a ball","झर्छ, डल्लो बन्दैन")],["moist",t("Holds a ball","डल्लो बन्छ")],["wet",t("Wet, water shows on hand","हात भिज्छ")]]);
  $("foot").innerHTML=`<p>${t("Guidance only. Confirm big decisions with your local Krishi Gyan Kendra or agriculture office.","यो मार्गदर्शन मात्र हो। ठूला निर्णय अघि कृषि ज्ञान केन्द्रसँग सल्लाह लिनुहोस्।")}</p><p>${t("Data:","तथ्याङ्क:")} <a href="https://soil.narc.gov.np/">NARC Digital Soil Map</a> · <a href="https://open-meteo.com/">Weather data by Open-Meteo.com</a> (CC BY 4.0) · FAO EcoCrop · <a href="https://fao.org/docrep/x0490e/x0490e0b.htm">FAO-56</a> · Saxton &amp; Rawls 2006 · © OpenStreetMap</p>`;
}
$("lang").onclick=()=>{ne=!ne;labels();render()};
$("go").onclick=analyse;
$("crop").onchange=()=>{if(D){renderBest();renderSuit();renderWater()}};
["stage","last","feel"].forEach(id=>$(id).onchange=()=>D&&renderWater());
$("sown").onchange=()=>D&&(renderBest(),renderSuit());
$("irr").onchange=()=>D&&(renderBest(),renderSuit());
["lat","lon"].forEach(id=>$(id).onchange=()=>setPoint($("lat").value,$("lon").value));
$("gps").onclick=()=>navigator.geolocation?navigator.geolocation.getCurrentPosition(p=>setPoint(p.coords.latitude,p.coords.longitude),()=>localizedText("status","Location not available. Tap the map instead.","स्थान पाइएन। नक्सामा थिच्नुहोस्।")):localizedText("status","GPS is unavailable in this browser.","यो ब्राउजरमा GPS उपलब्ध छैन।");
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
