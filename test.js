const assert=require("assert"),E=require("./public/engine.js"),C=require("./public/crops.js");
const soil=E.parseSoil({ph:"7.69 ",organic_matter:"1.67 %",total_nitrogen:"0.08 %",potassium:"198.02 kg/ha",p2o5:"38.9 kg/ha",sand:"29.96 %",clay:"16.54 %",slit:"55.51 %"});
assert.equal(soil.silt,55.51);assert.equal(E.texture(soil.sand,soil.silt,soil.clay),"Silt loam");
assert.equal(E.parseSoil({}),null);assert.equal(E.rate("n",soil.n),"Low");
const w=E.water(40,20,2.5);assert(w.fc>0.25&&w.fc<0.31&&w.wp>0.11&&w.wp<0.16,JSON.stringify(w));
assert.equal(E.trap(20,[10,18,33,47]),100);assert.equal(E.trap(5,[10,18,33,47]),0);
/* synthetic climate, for testing only */
const T=[15,18,23,28,30,30,29,29,28,26,21,17],R=[15,15,15,35,100,300,500,400,260,60,5,8];
const clim=T.map((t,i)=>({t,rh:75,rain:R[i],coldest:t-8}));
const rk=E.rank(C,soil,clim,200,true);
console.log(rk.map(a=>`${a.crop.id}:${a.score}`).join(" "));
assert(rk.find(a=>a.crop.id==="rice").score>=50);assert.equal(rk.find(a=>a.crop.id==="tea").verdict,"no");
const days=Array.from({length:37},(_,i)=>({date:"d"+i,rain:0,et0:4.5,prob:0}));
const wheat=C.find(c=>c.id==="wheat");
const run=o=>E.irrigation(wheat,soil,days,30,{stage:2,last:null,feel:"",theta:null,...o});
assert.equal(run({feel:"wet"}).action,"no");assert.equal(run({feel:"dry"}).action,"irrigate");
assert.equal(run({last:"d0"}).action,"irrigate");assert.equal(run({last:"d29"}).action,"no");assert.equal(run({}),null);
days[31]={date:"d31",rain:80,et0:3,prob:90};assert.equal(run({feel:"dry"}).action,"wait");
console.log("all engine tests passed");
