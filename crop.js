/* Climate/soil limits: FAO EcoCrop (copy at github.com/OpenCLIM/ecocrop).
   Kc, rooting depth, depletion fraction p: FAO Irrigation & Drainage Paper 56, Tables 12 and 22.
   Sowing months and season length: typical Nepal windows, APPROXIMATE - confirm with your local Krishi Gyan Kendra.
   t=[absMin,optMin,optMax,absMax] °C  r=[absMin,optMin,optMax,absMax] mm/season  ph=same
   sow={low:<1000 m, mid:1000-2000 m, high:>2000 m}: [sowing month, months in field] */
const CROPS=[
{id:"rice",en:"Rice",ne:"धान",t:[10,20,30,36],r:[1000,1500,2000,4000],ph:[4.5,5.5,7,9],tex:null,alt:2500,kc:[1.05,1.2,0.75],zr:0.5,p:0.2,paddy:true,sow:{low:[6,5],mid:[6,5],high:[5,6]}},
{id:"maize",en:"Maize",ne:"मकै",t:[10,18,33,47],r:[400,600,1200,1800],ph:[4.5,5,7,8.5],tex:["MO","HML"],alt:4000,kc:[0.3,1.2,0.5],zr:1.0,p:0.55,sow:{low:[3,4],mid:[4,5],high:[5,5]}},
{id:"wheat",en:"Wheat",ne:"गहुँ",t:[5,15,23,27],r:[300,750,900,1600],ph:[5.5,6,7,8.5],tex:["MO","HM"],alt:4500,kc:[0.3,1.15,0.35],zr:1.0,p:0.55,sow:{low:[11,5],mid:[11,6],high:[10,7]}},
{id:"barley",en:"Barley",ne:"जौ",t:[2,15,20,40],r:[200,500,1000,2000],ph:[6,6.5,7.5,8],tex:["M","HML"],alt:4400,kc:[0.3,1.15,0.25],zr:1.0,p:0.55,sow:{low:[11,5],mid:[11,6],high:[10,7]}},
{id:"millet",en:"Finger millet",ne:"कोदो",t:[8,18,30,35],r:[300,500,1100,4300],ph:[5.5,6,7,8.2],tex:["M","HML"],alt:2500,kc:[0.3,1.0,0.3],zr:1.0,p:0.55,sow:{low:[7,4],mid:[6,5],high:[5,5]}},
{id:"buckwheat",en:"Buckwheat",ne:"फापर",t:[7,17,27,40],r:[400,700,1000,1300],ph:[4.4,5,6.5,7.5],tex:["ML","ML"],alt:2000,sow:{low:[10,3],mid:[9,3],high:[5,4]}},
{id:"mustard",en:"Mustard",ne:"तोरी / रायो",t:[7,15,28,40],r:[500,700,2400,4200],ph:[5,5.5,6.5,8],tex:["MO","HML"],alt:2000,kc:[0.35,1.1,0.35],zr:1.0,p:0.6,sow:{low:[10,4],mid:[10,4],high:[9,5]}},
{id:"lentil",en:"Lentil",ne:"मसुरो",t:[5,15,29,32],r:[250,600,1000,2500],ph:[4.5,5.5,7.5,8.2],tex:["HM","HML"],alt:3800,kc:[0.4,1.1,0.3],zr:0.6,p:0.5,sow:{low:[11,5],mid:[10,6],high:[10,7]}},
{id:"chickpea",en:"Chickpea",ne:"चना",t:[7,15,29,35],r:[300,600,1000,1800],ph:[4.7,6,8.5,9.5],tex:["HM","HML"],alt:2300,kc:[0.4,1.0,0.35],zr:0.6,p:0.5,sow:{low:[11,5],mid:[10,5],high:[10,6]}},
{id:"pea",en:"Pea",ne:"केराउ",t:[4,10,24,30],r:[350,800,1200,2500],ph:[4.5,5.5,7,8.3],tex:["HML","HML"],alt:2700,kc:[0.4,1.15,0.3],zr:0.6,p:0.4,sow:{low:[10,4],mid:[10,5],high:[3,5]}},
{id:"soybean",en:"Soybean",ne:"भटमास",t:[10,20,33,38],r:[450,600,1500,1800],ph:[4.5,5.5,6.5,8.4],tex:["MO","HML"],alt:3000,kc:[0.4,1.15,0.5],zr:0.6,p:0.5,sow:{low:[6,4],mid:[6,5],high:[5,5]}},
{id:"potato",en:"Potato",ne:"आलु",t:[7,15,25,30],r:[250,500,800,2000],ph:[4.2,5,6.2,8.5],tex:["MO","HML"],alt:2800,kc:[0.5,1.15,0.75],zr:0.4,p:0.35,sow:{low:[11,4],mid:[1,4],high:[3,5]}},
{id:"tomato",en:"Tomato",ne:"गोलभेडा",t:[7,20,27,35],r:[400,600,1300,1800],ph:[5,5.5,6.8,7.5],tex:["MO","HML"],alt:2400,kc:[0.6,1.15,0.8],zr:0.7,p:0.4,sow:{low:[10,5],mid:[3,5],high:[4,5]}},
{id:"onion",en:"Onion",ne:"प्याज",t:[4,12,25,30],r:[300,350,600,2800],ph:[4.3,6,7,8.3],tex:["MO","HML"],alt:2000,kc:[0.7,1.05,0.75],zr:0.3,p:0.3,sow:{low:[12,5],mid:[12,6],high:[3,6]}},
{id:"cauliflower",en:"Cauliflower",ne:"काउली",t:[5,10,25,30],r:[450,600,1100,1900],ph:[5.5,6,7,8.5],tex:["M","HML"],alt:2000,kc:[0.7,1.05,0.95],zr:0.4,p:0.45,sow:{low:[10,4],mid:[9,4],high:[4,4]}},
{id:"sugarcane",en:"Sugarcane",ne:"उखु",t:[15,24,37,41],r:[1000,1500,2000,5000],ph:[4.5,5,8,9],tex:null,alt:1600,kc:[0.4,1.25,0.75],zr:1.2,p:0.65,sow:{low:[2,12],mid:[2,12],high:[2,12]}},
{id:"ginger",en:"Ginger",ne:"अदुवा",t:[13,19,29,35],r:[700,1400,3000,4000],ph:[4.3,6,7,7.5],tex:["MO","HML"],alt:1900,sow:{low:[4,9],mid:[4,9],high:[4,9]}},
{id:"tea",en:"Tea",ne:"चिया",t:[8,20,30,35],r:[1000,1400,2000,5000],ph:[4,4.5,5.5,6],tex:["HML","HML"],alt:2200,perennial:true,sow:{low:[1,12],mid:[1,12],high:[1,12]}}
];
if(typeof module!=="undefined")module.exports=CROPS;
