/* Pure calculation logic (no network, no DOM) so it can be tested with node. */
const Engine=(()=>{
const num=v=>{const n=parseFloat(v);return Number.isFinite(n)?n:null};
/* NARC Digital Soil Map response -> numbers. The API spells silt "slit". */
function parseSoil(j){
  if(!j||typeof j!=="object")return null;
  const s={ph:num(j.ph),om:num(j.organic_matter),soc:num(j.organic_carbon_gkg),n:num(j.total_nitrogen),p:num(j.p2o5),k:num(j.potassium),
    b:num(j.boron),zn:num(j.zinc),sand:num(j.sand),silt:num(j.slit??j.silt),clay:num(j.clay),
    parent:j.parentsoil||null,district:j.district||null,palika:j.palika||null,province:j.province||null};
  if(!(s.ph>2&&s.ph<11)||s.sand===null||s.clay===null||s.sand+s.clay<=0||s.sand+s.clay>101)return null;
  if(s.silt===null)s.silt=Math.max(0,100-s.sand-s.clay);
  return s;
}
/* USDA texture triangle */
function texture(sand,silt,clay){
  if(silt+1.5*clay<15)return"Sand";
  if(silt+2*clay<30)return"Loamy sand";
  if((clay>=7&&clay<20&&sand>52)||(clay<7&&silt<50))return"Sandy loam";
  if(clay>=7&&clay<27&&silt>=28&&silt<50&&sand<=52)return"Loam";
  if((silt>=50&&clay>=12&&clay<27)||(silt>=50&&silt<80&&clay<12))return"Silt loam";
  if(silt>=80&&clay<12)return"Silt";
  if(clay>=20&&clay<35&&silt<28&&sand>45)return"Sandy clay loam";
  if(clay>=27&&clay<40&&sand>20&&sand<=45)return"Clay loam";
  if(clay>=27&&clay<40&&sand<=20)return"Silty clay loam";
  if(clay>=35&&sand>45)return"Sandy clay";
  if(clay>=40&&silt>=40)return"Silty clay";
  return"Clay";
}
const texGroup=t=>["Sand","Loamy sand","Sandy loam"].includes(t)?"L":["Loam","Silt loam","Silt","Sandy clay loam"].includes(t)?"M":"H";
/* Ratings: Nepal Soil Management Directorate (OM, N, P, K). */
const LIMITS={om:[2.5,5],n:[0.1,0.2],p:[31,55],k:[110,280]};
function rate(key,v){if(v===null||!LIMITS[key])return null;const[a,b]=LIMITS[key];return v<a?"Low":v<=b?"Medium":"High"}
/* pH classes: NARC-NSSRC soil health card; above 7.5 is our label. */
function phClass(v){return v<5?"Extremely acidic":v<5.5?"Strongly acidic":v<6?"Moderately acidic":v<6.5?"Slightly acidic":v<=7.5?"Nearly neutral":"Alkaline"}
/* Saxton & Rawls (2006) field capacity and wilting point (m3/m3) */
function water(sand,clay,om){
  const S=sand/100,C=clay/100,M=Math.min(om??2,8);
  const a=-0.024*S+0.487*C+0.006*M+0.005*S*M-0.013*C*M+0.068*S*C+0.031;
  const b=-0.251*S+0.195*C+0.011*M+0.006*S*M-0.027*C*M+0.452*S*C+0.299;
  return{wp:a+0.14*a-0.02,fc:b+1.283*b*b-0.374*b-0.015};
}
/* 10-year daily archive -> 12 monthly normals */
function normals(d){
  const m=Array.from({length:12},()=>({t:0,lo:0,hi:0,rh:0,n:0,rain:0,years:new Set(),minBy:{}}));
  d.time.forEach((day,i)=>{
    const t=d.temperature_2m_mean[i],lo=d.temperature_2m_min[i],hi=d.temperature_2m_max[i],rh=d.relative_humidity_2m_mean[i],r=d.precipitation_sum[i];
    if([t,lo,hi,rh,r].some(v=>v===null||v===undefined))return;
    const y=day.slice(0,4),x=m[+day.slice(5,7)-1];
    x.t+=t;x.lo+=lo;x.hi+=hi;x.rh+=rh;x.rain+=r;x.n++;x.years.add(y);
    x.minBy[y]=Math.min(x.minBy[y]??99,lo);
  });
  return m.map(x=>{if(!x.n)throw new Error("climate data incomplete");const mins=Object.values(x.minBy);
    return{t:x.t/x.n,lo:x.lo/x.n,hi:x.hi/x.n,rh:x.rh/x.n,rain:x.rain/x.years.size,coldest:mins.reduce((a,b)=>a+b,0)/mins.length}});
}
const band=elev=>elev<1000?"low":elev<2000?"mid":"high";
/* 100 inside optimum, falls to 40 at the absolute limit, 0 beyond */
function trap(v,[a,b,c,d]){
  if(v<a||v>d)return 0;if(v>=b&&v<=c)return 100;
  return Math.round(v<b?40+60*(v-a)/(b-a):40+60*(d-v)/(d-c));
}
function season(crop,elev,clim){
  const[start,len]=crop.sow[band(elev)];
  const months=Array.from({length:len},(_,i)=>(start-1+i)%12);
  const rows=months.map(i=>clim[i]);
  const avg=k=>rows.reduce((s,r)=>s+r[k],0)/rows.length;
  const cold=rows.map(r=>r.coldest).filter(Number.isFinite);
  return{start,len,months,t:avg("t"),rh:avg("rh"),rain:rows.reduce((s,r)=>s+r.rain,0),coldest:cold.length?Math.min(...cold):null};
}
function assess(crop,soil,clim,elev,irrigated){
  const s=season(crop,elev,clim),f=[];
  f.push({key:"temp",score:trap(s.t,crop.t),value:s.t,need:[crop.t[1],crop.t[2]]});
  let rs=trap(s.rain,crop.r);
  if(s.rain<crop.r[1]&&irrigated)rs=100;
  f.push({key:"rain",score:rs,value:s.rain,need:[crop.r[1],crop.r[2]]});
  f.push({key:"ph",score:trap(soil.ph,crop.ph),value:soil.ph,need:[crop.ph[1],crop.ph[2]]});
  const tx=texture(soil.sand,soil.silt,soil.clay);
  if(crop.tex){const g=texGroup(tx);f.push({key:"tex",score:crop.tex[0].includes(g)?100:crop.tex[1].includes(g)?80:60,value:tx})}
  f.push({key:"alt",score:elev<=crop.alt?100:0,value:elev,need:[0,crop.alt]});
  const worst=Math.min(...f.map(x=>x.score));
  const mean=f.reduce((a,x)=>a+x.score,0)/f.length;
  return{crop,season:s,factors:f,score:worst,mean,verdict:worst>=75?"good":worst>=50?"care":"no",
    frost:!crop.perennial&&Number.isFinite(s.coldest)&&s.coldest<2};
}
const rank=(crops,soil,clim,elev,irr)=>crops.map(c=>assess(c,soil,clim,elev,irr)).sort((a,b)=>b.score-a.score||b.mean-a.mean);
/* FAO-56 style daily root-zone water balance.
   days: [{date,rain,et0,prob}], today = index of today.
   opts: {stage:0..3, last:"YYYY-MM-DD"|null, feel:""|"dry"|"moist"|"wet", theta:number|null} */
const effRain=r=>r<2?0:0.8*r;
function irrigation(crop,soil,days,today,o){
  if(!crop.kc||soil.om===null||soil.om===undefined)return null;
  const{fc,wp}=water(soil.sand,soil.clay,soil.om);
  const zr=o.stage===0?Math.min(0.3,crop.zr):o.stage===1?(crop.zr+Math.min(0.3,crop.zr))/2:crop.zr;
  const kc=[crop.kc[0],(crop.kc[0]+crop.kc[1])/2,crop.kc[1],crop.kc[2]][o.stage];
  const taw=1000*(fc-wp)*zr;
  const etcToday=kc*days[today].et0;
  const p=Math.min(0.8,Math.max(0.1,crop.p+0.04*(5-etcToday)));
  const raw=p*taw;
  const clamp=v=>Math.max(0,Math.min(taw,v));
  let D,from,basis;
  const li=o.last?days.findIndex(d=>d.date===o.last):-1;
  if(o.feel){D={dry:Math.min(taw,raw*1.15),moist:raw*0.5,wet:0}[o.feel];from=today;basis="feel"}
  else if(li>=0&&li<=today){D=0;from=li+1;basis="last"}
  else if(o.theta!==null&&o.theta!==undefined){D=clamp(1000*(fc-o.theta)*zr);from=today;basis="model"}
  else return null;
  for(let i=from;i<today;i++)D=clamp(D+kc*days[i].et0-effRain(days[i].rain));
  const next=days.slice(today,today+3);
  const rain3=next.reduce((s,d)=>s+((d.prob??0)>=60?effRain(d.rain):0),0);
  let action,inDays=null;
  if(D>=raw)action=rain3>=0.6*D?"wait":"irrigate";
  else{
    action="no";let x=D;
    for(let i=today;i<days.length;i++){x=clamp(x+kc*days[i].et0-((days[i].prob??0)>=60?effRain(days[i].rain):0));if(x>=raw){inDays=i-today+1;break}}
  }
  return{action,inDays,D,raw,taw,fc,wp,kc,zr,etc:etcToday,rain3,basis,net:D,gross:D/0.6};
}
return{parseSoil,texture,texGroup,rate,phClass,water,normals,band,trap,season,assess,rank,irrigation,effRain};
})();
if(typeof module!=="undefined")module.exports=Engine;
