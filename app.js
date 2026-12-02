const MAP_URL='https://raw.githubusercontent.com/geolonia/japanese-prefectures/master/map-mobile.svg';
const CFG=window.APP_CONFIG||{};
const SB_URL=CFG.supabaseUrl;
const SB_KEY=CFG.supabasePublishableKey;
const COLORS={red:'#d66b63',blue:'#5d83b8',green:'#5d987b',yellow:'#d4a84f',purple:'#9275aa',orange:'#d88952'};
const COLOR_NAMES={red:'コーラル',blue:'ブルー',green:'グリーン',yellow:'ゴールド',purple:'パープル',orange:'アンバー'};
const WORLD_URL='https://raw.githubusercontent.com/datasets/geo-countries/main/data/countries.geojson';
const WORLD_CATALOG_URL='./world-countries.json';
const WORLD_EXCLUDED=new Set(['JPN']);
const WORLD_REGIONS=['アジア','ヨーロッパ','アフリカ','北アメリカ','南アメリカ','オセアニア'];
let mapMode='japan'; let worldFeatures=null; let worldCatalog=[]; let worldView=null; let worldRegion='all'; let japanSvgText=null;
const REGIONS=['北海道','東北','関東','中部','近畿','中国','四国','九州・沖縄'];
const PREFS=[
['01','北海道','北海道'],['02','青森県','東北'],['03','岩手県','東北'],['04','宮城県','東北'],['05','秋田県','東北'],['06','山形県','東北'],['07','福島県','東北'],
['08','茨城県','関東'],['09','栃木県','関東'],['10','群馬県','関東'],['11','埼玉県','関東'],['12','千葉県','関東'],['13','東京都','関東'],['14','神奈川県','関東'],
['15','新潟県','中部'],['16','富山県','中部'],['17','石川県','中部'],['18','福井県','中部'],['19','山梨県','中部'],['20','長野県','中部'],['21','岐阜県','中部'],['22','静岡県','中部'],['23','愛知県','中部'],
['24','三重県','近畿'],['25','滋賀県','近畿'],['26','京都府','近畿'],['27','大阪府','近畿'],['28','兵庫県','近畿'],['29','奈良県','近畿'],['30','和歌山県','近畿'],
['31','鳥取県','中国'],['32','島根県','中国'],['33','岡山県','中国'],['34','広島県','中国'],['35','山口県','中国'],
['36','徳島県','四国'],['37','香川県','四国'],['38','愛媛県','四国'],['39','高知県','四国'],
['40','福岡県','九州・沖縄'],['41','佐賀県','九州・沖縄'],['42','長崎県','九州・沖縄'],['43','熊本県','九州・沖縄'],['44','大分県','九州・沖縄'],['45','宮崎県','九州・沖縄'],['46','鹿児島県','九州・沖縄'],['47','沖縄県','九州・沖縄']
];
const PREF=Object.fromEntries(PREFS.map(([code,name,region])=>[code,{code,name,region}]));
let db={game:null,players:[],stays:[],settlements:[]};
let route='map',selectedPref='',photoData='',photoName='',pending=null;
let loading=false,saveLock=false;

const clone=x=>JSON.parse(JSON.stringify(x));
const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Tokyo'});
const esc=s=>String(s??'').replace(/[&<>'\"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
const uid=()=>crypto.randomUUID?crypto.randomUUID():'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=Math.random()*16|0,v=c==='x'?r:(r&3|8);return v.toString(16)});
function headers(extra={}){return {'apikey':SB_KEY,'Authorization':`Bearer ${SB_KEY}`,'Content-Type':'application/json',...extra}}
async function sb(path,opts={}){
  if(!SB_URL||!SB_KEY)throw new Error('Supabase設定がありません');
  const res=await fetch(`${SB_URL}/rest/v1/${path}`,{...opts,headers:headers(opts.headers||{})});
  if(!res.ok){let t='';try{t=await res.text()}catch{};throw new Error(`${res.status} ${t}`)}
  if(res.status===204)return null;
  return res.json();
}
async function select(table,query='select=*'){
  return sb(`${table}?${query}`,{method:'GET'});
}
async function insert(table,row){
  return sb(table,{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(row)});
}
async function update(table,filter,row){
  return sb(`${table}?${filter}`,{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify(row)});
}
async function remove(table,filter){return sb(`${table}?${filter}`,{method:'DELETE'});}

function gameDefaults(){return {id:null,name:'ムラノ旅行記',home_points:5,other_points:10,is_active:true}}
function ensurePlayers(){
  const colors=['red','blue','green','yellow','purple','orange'];
  return colors.map((color,i)=>({
    id:null,slot:i+1,name:`プレイヤー${i+1}`,residence_prefecture:null,color
  }));
}
async function bootstrap(){
  if(loading)return;
  loading=true;
  try{
    await loadWorldCatalog().catch(()=>{});
    let games=await select('murano_travel_games','select=*&order=created_at.asc&limit=1');
    if(!games.length)games=await insert('murano_travel_games',gameDefaults());
    db.game=games[0];
    let players=await select('murano_travel_players',`select=*&game_id=eq.${db.game.id}&order=slot.asc`);
    if(!players.length){
      for(const p of ensurePlayers())players.push((await insert('murano_travel_players',{...p,game_id:db.game.id}))[0]);
    }else{
      for(const d of ensurePlayers()){
        if(!players.find(p=>p.slot===d.slot)){
          players.push((await insert('murano_travel_players',{...d,game_id:db.game.id}))[0]);
        }
      }
      players.sort((a,b)=>a.slot-b.slot);
    }
    db.players=players.slice(0,6);
    db.stays=await select('murano_travel_stays',`select=*&game_id=eq.${db.game.id}&order=stay_date.asc,created_at.asc`);
    db.settlements=await select('murano_travel_settlements',`select=*&game_id=eq.${db.game.id}&order=settled_at.asc`);
    render();
    ensureWorldData().catch(()=>{}); // preload for near-instant map switching
  }catch(e){
    console.error(e);renderError(e);
  }finally{loading=false}
}
function setSync(t,c=''){const el=document.querySelector('.sync-status');if(el){el.textContent=t;el.className=`sync-status ${c}`}}
function renderError(e){
  if(document.querySelector('#app')?.innerHTML.includes('screen-title'))return;
  document.querySelector('#app').innerHTML=`<main class="app"><section class="error-card"><h1>ただいま表示できません</h1><p>時間をおいて、もう一度お試しください。</p><button class="primary" onclick="location.reload()">再読み込み</button></section></main>`;
}
function excluded(){return new Set(db.players.map(p=>p.residence_prefecture).filter(Boolean))}
function recordMode(s){return s.map_type||'japan'}
function recordCode(s){const code=s.territory_code||s.prefecture_code;return (s.map_type||'japan')==='world'?normalizeWorldCode(code):code}
function modeStays(mode=mapMode){return db.stays.filter(s=>recordMode(s)===mode)}
function countryCode(f){
  const p=f.properties||{};
  const raw=[p['ISO3166-1-Alpha-3'],p.ISO_A3_EH,p.ISO_A3,p.ADM0_A3,p.SOV_A3,p.WB_A3,p.SU_A3,p.GU_A3].find(x=>x&&x!=='-99'&&x!=='-');
  if(raw)return String(raw).toUpperCase();
  const name=p.ADMIN||p.name||p.NAME||p.NAME_EN;
  return worldCatalog.find(c=>c.nameEn.toLowerCase()===String(name||'').toLowerCase())?.code||null;
}
function normalizeWorldCode(value){
  const raw=String(value||'').toUpperCase();
  if(worldCatalog.some(c=>c.code===raw))return raw;
  return worldCatalog.find(c=>c.alpha2===raw)?.code||raw;
}
function countryInfo(code){return worldCatalog.find(c=>c.code===normalizeWorldCode(code))||null;}
function territoryName(code,mode=mapMode){if(mode==='japan')return PREF[code]?.name||code;const f=worldFeatures?.find(x=>countryCode(x)===code);return f?.properties.ADMIN||f?.properties.name||code}
function validStays(){return db.stays.filter(s=>s.stay_date<=today())}
function owners(mode=mapMode){
  const result={},groups={};
  if(mode==='japan')PREFS.forEach(([c])=>{if(excluded().has(c))result[c]={type:'excluded'}});
  else if(worldFeatures)worldFeatures.forEach(f=>{const c=countryCode(f);if(c&&!WORLD_EXCLUDED.has(c))result[c]={type:'unowned'}});
  for(const s of modeStays(mode).filter(x=>x.stay_date<=today()))(groups[recordCode(s)]??=[]).push(s);
  for(const [code,list] of Object.entries(groups)){
    if(mode==='japan'&&excluded().has(code))continue;
    const latest=[...new Set(list.map(s=>s.stay_date))].sort().at(-1),same=list.filter(s=>s.stay_date===latest);
    result[code]=same.length>1?{type:'blank',date:latest}:{type:'owned',playerId:same[0].player_id,date:latest,stayId:same[0].id};
  }
  return result;
}
function ownersAt(date,mode=mapMode){
  const result={},groups={};
  if(mode==='japan')PREFS.forEach(([c])=>{if(excluded().has(c))result[c]={type:'excluded'}});
  for(const s of modeStays(mode)){if(s.stay_date>date)continue;(groups[recordCode(s)]??=[]).push(s)}
  for(const [code,list] of Object.entries(groups)){
    if(mode==='japan'&&excluded().has(code))continue;
    const latest=[...new Set(list.map(s=>s.stay_date))].sort().at(-1),same=list.filter(s=>s.stay_date===latest);
    result[code]=same.length>1?{type:'blank',date:latest}:{type:'owned',playerId:same[0].player_id,date:latest,stayId:same[0].id};
  }
  return result;
}

function countOwned(pid){return Object.values(owners()).filter(x=>x.type==='owned'&&x.playerId===pid).length}
function regionComplete(pid,region){
  const targets=PREFS.filter(([c,,r])=>r===region&&!excluded().has(c));
  return targets.length>0&&targets.every(([c])=>owners()[c]?.type==='owned'&&owners()[c].playerId===pid)
}
function regionCompleteAt(pid,region,ownership=ownersAt(today())){
  const targets=PREFS.filter(([c,,r])=>r===region&&!excluded().has(c));
  return targets.length>0&&targets.every(([c])=>ownership[c]?.type==='owned'&&ownership[c].playerId===pid)
}
function completedRegions(pid){return REGIONS.filter(r=>regionComplete(pid,r))}
/* ポイントは滞在登録時点で、その県を取得したプレイヤーに付与する。
   その後、別プレイヤーに所有権を奪われた場合は、その県から得たポイントを0として扱う。 */
function pointsFor(pid){
  let total=0;const active=modeStays(mapMode),owned=ownersAt(today(),mapMode);
  for(const st of active){
    const code=recordCode(st);if(st.player_id!==pid||(mapMode==='japan'&&excluded().has(code)))continue;
    const same=active.filter(x=>recordCode(x)===code),latest=same.map(x=>x.stay_date).sort().at(-1);
    if(st.stay_date!==latest)continue;const sameDate=same.filter(x=>x.stay_date===latest);
    if(sameDate.length!==1||sameDate[0].player_id!==pid)continue;
    if(mapMode==='world'){total+=10;continue;}
    const region=PREF[code]?.region,p=db.players.find(x=>x.id===pid);
    const homeRegion=p?.residence_prefecture?PREF[p.residence_prefecture]?.region:null;
    const base=region===homeRegion?Number(db.game.home_points):Number(db.game.other_points);
    total+=base*(regionCompleteAt(pid,region,owned)?1.5:1);
  }
  return Math.round(total*10)/10;
}

function cumulativePoints(pid){
  const historical=db.settlements.reduce((sum,row)=>sum+Number(row.snapshot?.points?.[pid]??0),0);
  return Math.round((historical+pointsFor(pid))*10)/10;
}

function nav(){
  return `<nav class="bottom-nav">${[['map','▦','マップ'],['record','✦','記録'],['history','▤','履歴'],['menu','☰','メニュー']].map(([r,i,t])=>`<button class="nav-btn ${route===r?'active':''}" data-route="${r}"><span>${i}</span>${t}</button>`).join('')}</nav>`;
}
function render(){
  document.querySelector('#app').innerHTML=`<main class="app">${route==='map'?mapScreen():route==='record'?recordScreen():route==='history'?historyScreen():route==='setup'?setupScreen():route==='admin'?adminScreen():route==='rules'?rulesScreen():menuScreen()}</main>${nav()}`;
  if(route==='map')loadMap();
}
function mapScreen(){
  const completed=mapMode==='japan'?db.players.flatMap(p=>completedRegions(p.id).map(r=>({p,r}))):[];
  const count=mapMode==='japan'?47-excluded().size:194;
  return `<header class="topbar"><div class="brand-lockup"><div class="brand-mark">旅</div><div><div class="eyebrow">旅の記録を、仲間と楽しむ</div><div class="game-logo">ムラノ旅行記</div></div></div><div class="map-switch"><button class="${mapMode==='japan'?'selected':''}" data-map-mode="japan">日本</button><button class="${mapMode==='world'?'selected':''}" data-map-mode="world">世界</button></div></header>
  <section class="map-intro"><div><span class="section-kicker">YOUR TRAVEL ATLAS</span><h1>${mapMode==='japan'?'日本の旅を、塗り重ねよう':'世界の旅を、地図に刻もう'}</h1><p>${mapMode==='japan'?'47都道府県の旅の記録と領土をひと目で。':'世界194か国の旅の記録と領土をひと目で。'}</p></div><div class="atlas-count"><strong>${count}</strong><span>${mapMode==='japan'?'都道府県':'か国'}</span></div></section>
  ${mapMode==='world'?`<div class="world-region-switch" aria-label="表示する地域">${[['all','世界全体'],...WORLD_REGIONS.map(r=>[r,r])].map(([v,label])=>`<button type="button" data-world-region="${esc(v)}" class="${worldRegion===v?'active':''}" aria-pressed="${worldRegion===v?'true':'false'}">${esc(label)}</button>`).join('')}</div>`:''}
  <section class="map-wrap"><div id="map">地図を読み込み中…</div></section>
  ${mapMode==='world'?worldDirectory() : ''}
  <div class="legend"><span><i class="legend-dot owned"></i>所有</span><span><i class="legend-dot blank"></i>同日登録</span><span><i class="legend-dot empty-dot"></i>未取得</span>${mapMode==='japan'?'<span><i class="legend-dot excluded-dot"></i>居住県</span>':''}<span class="target-count">${mapMode==='japan'?'地域制覇で1.5倍':'全ての国は一律ポイント'}</span></div>
  ${completed.length?`<section class="conquest-strip"><strong>地域統一ボーナス</strong>${completed.map(({p,r})=>`<span class="conquest-chip"><i style="background:${COLORS[p.color]}"></i>${esc(p.name)}・${r} <b>1.5倍</b></span>`).join('')}</section>`:''}
  <section class="players">${db.players.map(p=>`<button class="player" data-player="${p.id}"><span class="player-mark" style="--player-color:${COLORS[p.color]}"></span><span class="player-body"><span class="player-name">${esc(p.name)}</span><span class="player-label">ポイント</span><strong>${pointsFor(p.id)}<small> PT</small></strong><span class="player-count">${countOwned(p.id)}${mapMode==='japan'?'県':'か国'}</span></span><span class="player-index">${COLOR_NAMES[p.color]}</span></button>`).join('')}</section>`;
}

async function loadMap(){
  const el=document.querySelector('#map');if(!el)return;
  try{
    if(mapMode==='world'){await loadWorldMap(el);return;}
    if(!japanSvgText){const res=await fetch(MAP_URL,{cache:'force-cache'});if(!res.ok)throw new Error('map');japanSvgText=await res.text();}
    el.innerHTML=japanSvgText;
    const svg=el.querySelector('svg');if(!svg)throw new Error('svg');
    svg.querySelectorAll('path,line,polyline,polygon,rect,circle').forEach(n=>{
      if(!n.closest('.prefecture'))n.remove();
    });
    styleMap(svg);
    svg.querySelectorAll('.prefecture').forEach(g=>{
      const code=g.dataset.code;g.addEventListener('click',()=>showPref(code));
      g.setAttribute('tabindex','0');g.setAttribute('role','button');g.setAttribute('aria-label',PREF[code]?.name||'都道府県');
      g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();showPref(code)}})
    });
  }catch(e){el.innerHTML='<div class="map-error">地図を表示できませんでした。時間をおいて再度お試しください。</div>'}
}
async function loadWorldCatalog(){
  if(worldCatalog.length)return worldCatalog;
  const c=await fetch(WORLD_CATALOG_URL);if(!c.ok)throw new Error('country catalog');
  worldCatalog=(await c.json()).countries.filter(x=>x.code!=='JPN');
  return worldCatalog;
}
let worldDataPromise=null;
async function ensureWorldData(){
  await loadWorldCatalog();
  if(worldFeatures)return worldFeatures;
  if(!worldDataPromise){
    worldDataPromise=(async()=>{
      const r=await fetch(WORLD_URL,{cache:'force-cache'});if(!r.ok)throw new Error('world map');
      const g=await r.json();
      const allowed=new Set(worldCatalog.map(x=>x.code));
      const features=(g.features||[]).filter(f=>allowed.has(countryCode(f)));
      if(!features.length)throw new Error('国境データを認識できませんでした');
      worldFeatures=features;
      return worldFeatures;
    })().catch(e=>{worldDataPromise=null;throw e});
  }
  return worldDataPromise;
}
function naturalEarthPoint(lon,lat){
  const clampedLat=Math.max(-89.5,Math.min(89.5,lat));
  return [(lon+180)/360,(90-clampedLat)/180];
}
function geometryPath(geometry,project,center=0,clip={minX:0,maxX:1440,minY:0,maxY:720}){
  const paths=[];
  const clipEdge=(points,inside,intersect)=>{
    const out=[];
    if(!points.length)return out;
    let prev=points[points.length-1],prevIn=inside(prev);
    for(const cur of points){
      const curIn=inside(cur);
      if(curIn!==prevIn)out.push(intersect(prev,cur));
      if(curIn)out.push(cur);
      prev=cur;prevIn=curIn;
    }
    return out;
  };
  const clipPolygon=points=>{
    let p=points;
    p=clipEdge(p,q=>q[0]>=clip.minX,(a,b)=>[clip.minX,a[1]+(b[1]-a[1])*(clip.minX-a[0])/(b[0]-a[0])]);
    p=clipEdge(p,q=>q[0]<=clip.maxX,(a,b)=>[clip.maxX,a[1]+(b[1]-a[1])*(clip.maxX-a[0])/(b[0]-a[0])]);
    p=clipEdge(p,q=>q[1]>=clip.minY,(a,b)=>[a[0]+(b[0]-a[0])*(clip.minY-a[1])/(b[1]-a[1]),clip.minY]);
    p=clipEdge(p,q=>q[1]<=clip.maxY,(a,b)=>[a[0]+(b[0]-a[0])*(clip.maxY-a[1])/(b[1]-a[1]),clip.maxY]);
    return p;
  };
  const addRing=ring=>{
    if(!ring||ring.length<4)return;
    // Unwrap each ring so consecutive points never jump across the
    // antimeridian. Then render shifted copies and clip them to the map.
    const unwrapped=[];
    let previous=null;
    for(const point of ring){
      let lon=Number(point[0]),lat=Number(point[1]);
      if(!Number.isFinite(lon)||!Number.isFinite(lat))continue;
      if(previous===null){
        while(lon-center>180)lon-=360;
        while(lon-center< -180)lon+=360;
      }else{
        while(lon-previous>180)lon-=360;
        while(lon-previous< -180)lon+=360;
      }
      unwrapped.push([lon,lat]);previous=lon;
    }
    if(unwrapped.length<4)return;
    for(const shift of [-360,0,360]){
      const projected=unwrapped.map(([lon,lat])=>project(lon+shift,lat));
      const clipped=clipPolygon(projected);
      if(clipped.length<3)continue;
      let d=`M${clipped[0][0].toFixed(2)},${clipped[0][1].toFixed(2)} `;
      for(let i=1;i<clipped.length;i++)d+=`L${clipped[i][0].toFixed(2)},${clipped[i][1].toFixed(2)} `;
      paths.push(d+'Z');
    }
  };
  const addPolygon=poly=>poly.forEach(addRing);
  if(geometry?.type==='Polygon')addPolygon(geometry.coordinates);
  else if(geometry?.type==='MultiPolygon')geometry.coordinates.forEach(addPolygon);
  return paths.join(' ');
}
function removeLegacyWorldZoomControls(){
  const selectors='.world-map-tools,[data-world-zoom],.map-zoom-controls,.map-zoom,.zoom-controls';
  document.querySelectorAll(selectors).forEach(node=>node.remove());
  const mapRoot=document.querySelector('.map-wrap')||document.querySelector('#map')||document;
  mapRoot.querySelectorAll('button').forEach(button=>{
    if(button.closest('[data-world-region]'))return;
    const label=(button.textContent||'').replace(/\s+/g,'').trim();
    if(['全体','世界全体','+','＋','-','−','−全体'].includes(label))button.remove();
  });
  if(!document.getElementById('murano-hide-world-zoom-controls')){
    const style=document.createElement('style');
    style.id='murano-hide-world-zoom-controls';
    style.textContent=`
      .world-map-tools,[data-world-zoom],.map-zoom-controls,.map-zoom,.zoom-controls{display:none!important}
      #world-svg{display:block;width:100%;height:100%;touch-action:none;overflow:hidden}
      #world-svg .world-country{stroke:#96958d;stroke-width:.28;vector-effect:non-scaling-stroke}
    `;
    document.head.appendChild(style);
  }
}
async function loadWorldMap(el){
  el.innerHTML='<div class="map-loading">世界地図を読み込んでいます…</div>';
  await ensureWorldData();
  if(mapMode!=='world'||!el.isConnected)return;
  removeLegacyWorldZoomControls();
  const directory=document.querySelector('.country-directory');if(directory)directory.outerHTML=worldDirectory();
  el.innerHTML=`<svg id="world-svg" viewBox="0 0 1440 720" role="img" aria-label="世界地図"></svg><div class="map-gesture-hint">ドラッグで移動・ピンチで拡大</div>`;
  const svg=el.querySelector('#world-svg');
  enableWorldGestures(svg);
  renderWorldRegionPaths(worldRegion);
  removeLegacyWorldZoomControls();
}
function worldOwnerColor(v){
  if(v?.type==='owned'){
    const player=db.players.find(p=>p.id===v.playerId);
    return player?COLORS[player.color]:'#fffdf8';
  }
  return v?.type==='blank'?'#c9c8c2':'#fffdf8';
}
function updateMapColors(){
  if(route!=='map')return;
  if(mapMode==='world'){
    const o=owners('world');
    document.querySelectorAll('#world-svg .world-country').forEach(path=>{
      path.setAttribute('fill',worldOwnerColor(o[path.dataset.country]));
    });
  }else{
    const svg=document.querySelector('#map svg');
    if(svg)styleMap(svg);
  }
}
const WORLD_REGION_CODESETS={
  'アジア':new Set(('AFG ARM AZE BHR BGD BTN BRN KHM CHN CYP GEO IND IDN IRN IRQ ISR JPN JOR KAZ KWT KGZ LAO LBN MYS MDV MNG MMR NPL PRK OMN PAK PSE PHL QAT SAU SGP KOR LKA SYR TWN TJK THA TLS TUR TKM ARE UZB VNM YEM').split(' ')),
  'ヨーロッパ':new Set(('ALB AND AUT BLR BEL BIH BGR HRV CZE DNK EST FIN FRA DEU GRC HUN ISL IRL ITA LVA LIE LTU LUX MLT MDA MCO MNE NLD MKD NOR POL PRT ROU RUS SMR SRB SVK SVN ESP SWE CHE UKR GBR VAT').split(' ')),
  'アフリカ':new Set(('DZA AGO BEN BWA BFA BDI CPV CMR CAF TCD COM COG COD CIV DJI EGY GNQ ERI SWZ ETH GAB GMB GHA GIN GNB KEN LSO LBR LBY MDG MWI MLI MRT MUS MAR MOZ NAM NER NGA RWA STP SEN SYC SLE SOM ZAF SSD SDN TZA TGO TUN UGA ZMB ZWE').split(' ')),
  '北アメリカ':new Set(('ATG BHS BRB BLZ CAN CRI CUB DMA DOM SLV GRD GTM HTI HND JAM MEX NIC PAN KNA LCA VCT TTO USA').split(' ')),
  '南アメリカ':new Set(('ARG BOL BRA CHL COL ECU GUY PRY PER SUR URY VEN').split(' ')),
  'オセアニア':new Set(('AUS FJI KIR MHL FSM NRU NZL PLW PNG WSM SLB TON TUV VUT').split(' '))
};
function normalizeWorldRegion(value){
  const v=String(value||'').trim().toLowerCase();
  const aliases={
    'asia':'アジア','eastern asia':'アジア','south-eastern asia':'アジア','southern asia':'アジア','western asia':'アジア',
    'europe':'ヨーロッパ','eastern europe':'ヨーロッパ','western europe':'ヨーロッパ','southern europe':'ヨーロッパ','northern europe':'ヨーロッパ',
    'africa':'アフリカ','eastern africa':'アフリカ','western africa':'アフリカ','northern africa':'アフリカ','southern africa':'アフリカ','middle africa':'アフリカ',
    'north america':'北アメリカ','northern america':'北アメリカ','central america':'北アメリカ','caribbean':'北アメリカ',
    'south america':'南アメリカ','latin america':'南アメリカ',
    'oceania':'オセアニア','australia and new zealand':'オセアニア','melanesia':'オセアニア','micronesia':'オセアニア','polynesia':'オセアニア'
  };
  if(WORLD_REGIONS.includes(value))return value;
  return aliases[v]||'';
}
function regionForWorldCountry(code,feature){
  for(const region of WORLD_REGIONS){
    if(WORLD_REGION_CODESETS[region]?.has(code))return region;
  }
  const info=countryInfo(code);
  const raw=info?.region||feature?.properties?.CONTINENT||feature?.properties?.continent||feature?.properties?.REGION_UN||'';
  return normalizeWorldRegion(raw);
}
const WORLD_REGION_FRAMES={
  // Bounds follow the supplied reference screenshots rather than auto-fitting
  // the largest geometry in each region.
  'アジア':       {west:25,east:180,south:-15,north:82,center:102},
  'ヨーロッパ':   {west:-25,east:70,south:34,north:72,center:20},
  'アフリカ':     {west:-22,east:55,south:-36,north:38,center:16},
  '北アメリカ':   {west:-170,east:-50,south:5,north:85,center:-110},
  '南アメリカ':   {west:-85,east:-30,south:-58,north:15,center:-58},
  'オセアニア':   {west:110,east:200,south:-50,north:15,center:155}
};
function worldX(lon,center){
  let delta=((lon-center+540)%360)-180;
  return (delta+180)/360*1440;
}
function renderWorldRegionPaths(region){
  const svg=document.querySelector('#world-svg');
  if(!svg||!worldFeatures)return;
  worldView=null;

  const selected=region==='all'
    ? worldFeatures.filter(f=>!WORLD_EXCLUDED.has(countryCode(f))&&countryInfo(countryCode(f)))
    : worldFeatures.filter(f=>{
        const code=countryCode(f);
        return code&&!WORLD_EXCLUDED.has(code)&&countryInfo(code)&&regionForWorldCountry(code,f)===region;
      });
  if(!selected.length){
    svg.innerHTML='';
    svg.setAttribute('aria-label',`${region}の国境データがありません`);
    return;
  }

  // Geographic windows are intentionally fixed per region. This prevents
  // switch order, prior pan/zoom, and outlier territories from changing layout.
  const frames={
    'アジア':{west:25,east:180,south:-15,north:82,center:102},
    'ヨーロッパ':{west:-25,east:75,south:30,north:82,center:25},
    'アフリカ':{west:-22,east:55,south:-36,north:38,center:16},
    '北アメリカ':{west:-170,east:-50,south:5,north:85,center:-110},
    '南アメリカ':{west:-85,east:-30,south:-58,north:15,center:-58},
    'オセアニア':{west:110,east:200,south:-50,north:15,center:155}
  };
  const frame=region==='all'
    ? {west:-180,east:180,south:-90,north:90,center:0}
    : (frames[region]||frames['アジア']);
  const project=(lon,lat)=>[
    (lon-frame.center+180)/360*1440,
    (90-Math.max(-90,Math.min(90,lat)))/180*720
  ];
  const clip={
    minX:project(frame.west,0)[0],
    maxX:project(frame.east,0)[0],
    minY:project(0,frame.north)[1],
    maxY:project(0,frame.south)[1]
  };

  const ownerMap=owners('world');
  svg.innerHTML=selected.map(f=>{
    const code=countryCode(f),info=countryInfo(code);
    if(!info)return '';
    const d=geometryPath(f.geometry,project,frame.center,clip);
    if(!d)return '';
    return `<path class="world-country" data-country="${esc(code)}" data-region="${esc(regionForWorldCountry(code,f))}" d="${d}" fill="${worldOwnerColor(ownerMap[code])}" stroke="#96958d" stroke-width=".28" vector-effect="non-scaling-stroke" fill-rule="evenodd" tabindex="0" role="button" aria-label="${esc(info.name)}"><title>${esc(info.name)}</title></path>`;
  }).join('');
  svg.setAttribute('aria-label',region==='all'?'世界地図':`${region}の地図`);
  svg.querySelectorAll('[data-country]').forEach(n=>{
    n.addEventListener('click',()=>showCountry(n.dataset.country));
    n.addEventListener('keydown',e=>{
      if(e.key==='Enter'||e.key===' '){e.preventDefault();showCountry(n.dataset.country);}
    });
  });

  // Convert the geographic frame to the original map coordinate system.
  // Expand only the shorter dimension to match the card ratio; never shift
  // the geographic center or inherit a previous region's viewBox.
  let x=clip.minX,y=clip.minY,w=clip.maxX-clip.minX,h=clip.maxY-clip.minY;
  if(region==='all'){
    x=0;y=0;w=1440;h=720;
  }else{
    const rect=svg.getBoundingClientRect();
    const aspect=rect.width>0&&rect.height>0?rect.width/rect.height:1.5;
    const frameAspect=w/h;
    if(frameAspect>aspect){
      const targetH=w/aspect,extra=(targetH-h)/2;
      y=Math.max(0,y-extra);h=targetH;
    }else{
      const targetW=h*aspect,extra=(targetW-w)/2;
      x-=extra;w=targetW;
    }
  }
  worldView={x,y,w,h,base:{x,y,w,h},region};
  svg.setAttribute('viewBox',`${x} ${y} ${w} ${h}`);
  svg.setAttribute('preserveAspectRatio','xMidYMid meet');
}
function fitWorldRegion(region){
  if(!worldFeatures)return;
  worldRegion=region;
  worldView=null;
  removeLegacyWorldZoomControls();
  renderWorldRegionPaths(region);
}
function worldDirectory(){
  const list=worldCatalog.length?worldCatalog:[];
  return `<section class="country-directory"><div class="directory-head"><div><span class="section-kicker">COUNTRY INDEX</span><h2>国から探す</h2></div><span class="directory-count">194か国</span></div><input id="country-search" type="search" placeholder="国名で検索" aria-label="国名で検索"><select id="country-region" aria-label="地域で絞り込む"><option value="">すべての地域</option>${WORLD_REGIONS.map(r=>`<option value="${r}">${r}</option>`).join('')}</select><div id="country-results" class="country-results">${renderCountryResults(list.slice(0,18))}</div><button class="secondary country-more" id="country-more" type="button">さらに表示</button></section>`;
}
function renderCountryResults(items){
  return items.map(c=>`<button type="button" class="country-result" data-country="${c.code}"><span>${esc(c.name)}</span><small>${c.region}</small></button>`).join('')||'<p class="empty">該当する国がありません。</p>';
}
function refreshCountryDirectory(){
  const results=document.querySelector('#country-results');if(!results)return;
  const q=(document.querySelector('#country-search')?.value||'').trim().toLocaleLowerCase();
  const region=document.querySelector('#country-region')?.value||'';
  const filtered=worldCatalog.filter(c=>(!region||c.region===region)&&(!q||c.name.toLocaleLowerCase().includes(q)||c.nameEn.toLocaleLowerCase().includes(q)||c.code.toLowerCase().includes(q)));
  results.innerHTML=renderCountryResults(filtered.slice(0,194));
  const more=document.querySelector('#country-more');if(more)more.hidden=filtered.length<=18;
}
function showCountry(code){
  const info=countryInfo(code);if(!info)return;
  const v=owners('world')[code]||{},p=db.players.find(x=>x.id===v.playerId);
  const visits=modeStays('world').filter(s=>recordCode(s)===code).length;
  openSheet(`<button class="sheet-close" data-close>×</button><span class="section-kicker">${info.region} · ${info.alpha2}</span><h2>${esc(info.name)}</h2><div class="row"><span class="label">領土</span><b>${v.type==='owned'?`${esc(p?.name||'')}が所有`:v.type==='blank'?'同日登録・未確定':'未取得'}</b></div>${v.date?`<div class="row"><span class="label">最新の訪問日</span><b>${v.date}</b></div>`:''}<div class="row"><span class="label">旅行記録</span><b>${visits}件</b></div><div class="row"><span class="label">首都</span><b>${esc(info.capital||'—')}</b></div><div class="row"><span class="label">通貨</span><b>${esc(info.currency||'—')}</b></div><div class="row"><span class="label">公用語等</span><b>${esc(info.languages||'—')}</b></div><div class="row"><span class="label">獲得ポイント</span><b>10 PT</b></div><button class="primary" data-record-country="${esc(code)}">＋ この国の旅行を記録</button>`);
}
function applyWorldZoom(factor){
  if(!worldView)return;
  const v=worldView,cx=v.x+v.w/2,cy=v.y+v.h/2,w=Math.max(45,Math.min(1440,v.w/factor));
  setWorldView(cx-w/2,cy-w/4,w,w/2);
}
function setWorldView(x,y,w,h){
  const svg=document.querySelector('#world-svg');if(!svg||!worldView)return;
  w=Math.max(35,Math.min(1440,w));
  h=Math.max(25,Math.min(720,h));
  x=Math.max(0,Math.min(1440-w,x));
  y=Math.max(0,Math.min(720-h,y));
  worldView={...worldView,x,y,w,h};
  svg.setAttribute('viewBox',`${x} ${y} ${w} ${h}`);
}
function enableWorldGestures(svg){
  if(!svg)return;
  const pointers=new Map();let start=null,moved=false,suppressClick=false;
  const point=e=>{
    const r=svg.getBoundingClientRect();
    return {x:(e.clientX-r.left)/r.width*1440,y:(e.clientY-r.top)/r.height*720};
  };
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  svg.style.touchAction='none';
  svg.addEventListener('pointerdown',e=>{
    if(e.pointerType==='mouse'&&e.button!==0)return;
    svg.setPointerCapture?.(e.pointerId);
    pointers.set(e.pointerId,point(e));
    moved=false;
    if(pointers.size===1)start={view:{...worldView},point:point(e)};
    else if(pointers.size===2){
      const pts=[...pointers.values()];
      start={view:{...worldView},distance:distance(pts[0],pts[1]),center:{x:(pts[0].x+pts[1].x)/2,y:(pts[0].y+pts[1].y)/2}};
    }
  });
  svg.addEventListener('pointermove',e=>{
    if(!pointers.has(e.pointerId))return;
    pointers.set(e.pointerId,point(e));
    const v=start?.view;if(!v)return;
    if(pointers.size===1){
      const p=point(e),dx=p.x-start.point.x,dy=p.y-start.point.y;
      if(Math.abs(dx)+Math.abs(dy)>4)moved=true;
      setWorldView(v.x-dx*(v.w/1440),v.y-dy*(v.h/720),v.w,v.h);
    }else if(pointers.size>=2){
      const pts=[...pointers.values()].slice(0,2);
      const dist=distance(pts[0],pts[1]);
      const center={x:(pts[0].x+pts[1].x)/2,y:(pts[0].y+pts[1].y)/2};
      if(Math.abs(dist-start.distance)>2)moved=true;
      const factor=start.distance/Math.max(1,dist);
      const w=v.w*factor,h=v.h*factor;
      const anchorX=v.x+start.center.x/1440*v.w;
      const anchorY=v.y+start.center.y/720*v.h;
      setWorldView(anchorX-center.x/1440*w,anchorY-center.y/720*h,w,h);
    }
  });
  const finish=e=>{
    pointers.delete(e.pointerId);
    if(moved){suppressClick=true;setTimeout(()=>suppressClick=false,180);}
    if(pointers.size===1){
      const p=[...pointers.values()][0];
      start={view:{...worldView},point:p};
    }else if(!pointers.size)start=null;
  };
  svg.addEventListener('pointerup',finish);
  svg.addEventListener('pointercancel',finish);
  svg.addEventListener('click',e=>{
    if(suppressClick){e.stopPropagation();e.preventDefault();}
  },true);
}
function styleMap(svg){
  const o=owners();
  svg.querySelectorAll('.prefecture').forEach(g=>{
    const v=o[g.dataset.code];let fill='#fffdf8';
    if(v?.type==='owned')fill=COLORS[db.players.find(p=>p.id===v.playerId)?.color]||fill;
    if(v?.type==='blank')fill='#d7d7d7';if(v?.type==='excluded')fill='#888';
    g.style.fill=fill;g.style.stroke='#8f887c';g.style.strokeWidth='1.3';g.style.strokeLinejoin='round';
  });
}
function showPref(code){
  const v=owners()[code]||{},p=db.players.find(x=>x.id===v.playerId);
  openSheet(`<button class="sheet-close" data-close>×</button><h2>${PREF[code].name}</h2>
  <div class="row"><span class="label">状態</span><b>${v.type==='excluded'?'対象外':v.type==='blank'?'ブランク':v.type==='owned'?`${esc(p?.name||'')}が所有`:'未取得'}</b></div>
  ${v.date?`<div class="row"><span class="label">登録日</span><b>${v.date}</b></div>`:''}
  ${v.type!=='excluded'?`<button class="primary" data-record-pref="${code}">＋ この県の旅行を記録</button>`:''}`);
}
function showPlayer(pid){
  const p=db.players.find(x=>x.id===pid),list=Object.entries(owners()).filter(([c,v])=>v.playerId===pid),regs=mapMode==='japan'?completedRegions(pid):[];
  openSheet(`<button class="sheet-close" data-close>×</button><h2>${esc(p.name)}</h2><div class="row"><span class="label">色</span><b>${COLOR_NAMES[p.color]}</b></div>
  <div class="row"><span class="label">現在のポイント</span><b>${pointsFor(pid)} PT</b></div><div class="row"><span class="label">累積ポイント</span><b>${cumulativePoints(pid)} PT</b></div>
  <div class="row"><span class="label">所有${mapMode==='japan'?'県':'か国'}</span><b>${list.length}</b></div>
  ${regs.length?`<div class="conquest-detail"><strong>地方制覇</strong>${regs.map(r=>`<div>✓ ${r}　<b>1.5倍</b></div>`).join('')}</div>`:''}
  ${mapMode==='japan'?`<div class="row"><span class="label">居住県</span><b>${p.residence_prefecture?PREF[p.residence_prefecture]?.name:'未設定'}</b></div>`:''}
  <h3>所有${mapMode==='japan'?'都道府県':'国'}</h3><div class="owner-list">${list.map(([c])=>`<span class="tag">${esc(territoryName(c,mapMode))}</span>`).join('')||'<span class="label">まだありません</span>'}</div>`);
}
function recordScreen(){
  const selected=selectedPref&&!excluded().has(selectedPref)?selectedPref:'';
  return `<h1 class="screen-title">旅行を記録</h1><p class="screen-sub">${mapMode==='japan'?'旅行した都道府県':'訪れた国'}を記録します。</p>
  <form class="form" id="record-form" novalidate>
  <div class="field"><label for="record-player">プレイヤー（色）</label><select id="record-player" required>${db.players.map(p=>`<option value="${p.id}">${COLOR_NAMES[p.color]}（${esc(p.name)}）</option>`).join('')}</select></div>
  <div class="field"><label for="record-pref">${mapMode==='japan'?'都道府県':'国・地域'}</label><select id="record-pref" required><option value="">選択してください</option>${mapMode==='japan'?PREFS.map(([c,n])=>`<option value="${c}" ${selected===c?'selected':''}>${n}</option>`).join(''):worldCatalog.slice().sort((x,y)=>x.name.localeCompare(y.name,'ja')).map(c=>`<option value="${c.code}" ${selected===c.code?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div>
  <div class="field"><label for="record-date">滞在日</label><input class="date-input" id="record-date" type="date" max="${today()}" value="${today()}" required></div>
  <div class="field"><label for="record-type">滞在種別</label><select id="record-type" required><option>食事</option><option>観光</option><option>宿泊</option><option>旅行</option><option>その他</option></select></div>
  <div class="field"><label>証拠写真 1枚</label><label class="file-picker"><span>写真ライブラリから選択</span><span id="photo-name">${esc(photoName||'未選択')}</span><input id="record-photo" type="file" accept="image/*" required></label><div id="photo-preview">${photoData?`<img class="preview" src="${photoData}" alt="プレビュー">`:''}</div></div>
  <div class="field"><label for="record-comment">コメント（任意）</label><textarea id="record-comment" maxlength="300" placeholder="旅のメモなど"></textarea></div>
  <button class="primary" id="confirm-record" type="button" disabled>登録の確認画面へ</button></form>`;
}
function updateRecordButton(){
  const b=document.querySelector('#confirm-record');if(!b)return;
  b.disabled=!(document.querySelector('#record-player')?.value&&document.querySelector('#record-pref')?.value&&document.querySelector('#record-date')?.value&&document.querySelector('#record-type')?.value&&document.querySelector('#record-photo')?.files?.length&&photoData);
}
function compressImage(file){
  return new Promise((resolve,reject)=>{
    if(!file || !file.type || !file.type.startsWith('image/')){reject(new Error('画像ファイルを選択してください'));return}
    const reader=new FileReader();
    reader.onerror=()=>reject(new Error('写真ファイルを読み込めませんでした'));
    reader.onload=()=>{
      const img=new Image();
      img.onerror=()=>reject(new Error('写真を画像として開けませんでした'));
      img.onload=()=>{
        try{
          const max=900,scale=Math.min(1,max/Math.max(img.width,img.height));
          const canvas=document.createElement('canvas');
          canvas.width=Math.max(1,Math.round(img.width*scale));
          canvas.height=Math.max(1,Math.round(img.height*scale));
          const ctx=canvas.getContext('2d');
          if(!ctx)throw new Error('画像処理を開始できませんでした');
          ctx.fillStyle='#fffefa';ctx.fillRect(0,0,canvas.width,canvas.height);
          ctx.drawImage(img,0,0,canvas.width,canvas.height);
          const data=canvas.toDataURL('image/jpeg',.72);
          if(!data || data==='data:,')throw new Error('写真を圧縮できませんでした');
          resolve(data);
        }catch(error){reject(error)}
      };
      img.src=String(reader.result||'');
    };
    reader.readAsDataURL(file);
  });
}
async function handlePhotoChange(input){
  const f=input.files?.[0],name=document.querySelector('#photo-name'),preview=document.querySelector('#photo-preview');
  if(!f){photoData='';photoName='';if(name)name.textContent='未選択';if(preview)preview.innerHTML='';updateRecordButton();return}
  photoName=f.name;if(name)name.textContent=f.name;
  try{photoData=await compressImage(f);if(preview)preview.innerHTML=`<img class="preview" src="${photoData}" alt="証拠写真プレビュー">`;}
  catch{photoData='';alert('写真を読み込めませんでした。別の写真を選択してください。')}
  updateRecordButton();
}
function openRecordConfirm(){
  const d={playerId:document.querySelector('#record-player').value,prefecture:document.querySelector('#record-pref').value,date:document.querySelector('#record-date').value,type:document.querySelector('#record-type').value,comment:document.querySelector('#record-comment').value.trim(),photo:photoData,photoName};
  if(!d.playerId||!d.prefecture||!d.date||!d.type||!d.photo)return;
  if(d.date>today())return alert('未来の日付は登録できません。');if(mapMode==='japan'&&excluded().has(d.prefecture))return alert('現在の居住県は対象外です。');
  pending=d;const p=db.players.find(x=>x.id===d.playerId);
  openSheet(`<button class="sheet-close" data-close>×</button><h2>登録内容の確認</h2><div class="confirm-card">
  <div class="row"><span class="label">プレイヤー</span><b>${COLOR_NAMES[p.color]}（${esc(p.name)}）</b></div><div class="row"><span class="label">${mapMode==='japan'?'都道府県':'国'}</span><b>${esc(territoryName(d.prefecture,mapMode))}</b></div>
  <div class="row"><span class="label">滞在日</span><b>${d.date}</b></div><div class="row"><span class="label">種別</span><b>${d.type}</b></div><img class="thumb" src="${d.photo}" alt="証拠写真">${d.comment?`<p>${esc(d.comment)}</p>`:''}</div>
  <div class="actions"><button class="secondary" data-close>戻る</button><button class="primary" id="final-register">登録する</button></div>`);
}
async function confirmPending(){
  if(!pending||saveLock)return;saveLock=true;
  try{
    const d=pending;
    await insert('murano_travel_stays',{game_id:db.game.id,player_id:d.playerId,prefecture_code:mapMode==='japan'?d.prefecture:'00',map_type:mapMode,territory_code:d.prefecture,stay_date:d.date,stay_type:d.type,photo_path:d.photo,comment:d.comment||null});
    pending=null;photoData='';photoName='';selectedPref='';closeSheet();await refresh();route='history';render();alert('旅行記録を登録しました。');
  }catch(e){alert(`登録できませんでした。\
${e.message}`)}finally{saveLock=false}
}
async function refresh(){
  db.stays=await select('murano_travel_stays',`select=*&game_id=eq.${db.game.id}&order=stay_date.asc,created_at.asc`);
  db.players=await select('murano_travel_players',`select=*&game_id=eq.${db.game.id}&order=slot.asc`);
  db.settlements=await select('murano_travel_settlements',`select=*&game_id=eq.${db.game.id}&order=settled_at.asc`);
  db.game=(await select('murano_travel_games',`select=*&id=eq.${db.game.id}&limit=1`))[0];
}
function historyScreen(){
  const rows=[...db.stays].sort((a,b)=>`${b.stay_date}${b.created_at}`.localeCompare(`${a.stay_date}${a.created_at}`));
  return `<h1 class="screen-title">旅の記録</h1><div class="record-list">${rows.length?rows.map(s=>`<article class="record"><div class="record-head"><div><h3>${esc(territoryName(recordCode(s),recordMode(s)))}・${esc(db.players.find(p=>p.id===s.player_id)?.name||'')}</h3><small>${s.stay_date} / ${esc(s.stay_type)}</small></div><button class="danger" data-delete-stay="${s.id}">削除</button></div>${s.photo_path?`<img src="${s.photo_path}" alt="証拠写真">`:''}${s.comment?`<p>${esc(s.comment)}</p>`:''}</article>`).join(''):'<div class="empty">まだ旅行記録がありません。</div>'}</div>`;
}
function setupScreen(){
  return `<h1 class="screen-title">プレイヤー登録・変更</h1><p class="screen-sub">最大6人の名前・居住県・色を設定できます。</p>
  <div class="setup-grid">${db.players.map((p,i)=>`<div class="player-setup"><div class="setup-color-title"><span class="color-dot" style="background:${COLORS[p.color]}"></span><strong>${COLOR_NAMES[p.color]}</strong><input data-p-name="${p.id}" value="${esc(p.name)}" aria-label="${COLOR_NAMES[p.color]}のプレイヤー名"></div>
  <select data-p-res="${p.id}" aria-label="${COLOR_NAMES[p.color]}の居住県"><option value="">居住県なし</option>${PREFS.map(([c,n])=>`<option value="${c}" ${p.residence_prefecture===c?'selected':''}>${n}</option>`).join('')}</select>
  <select class="color-select" data-p-color="${p.id}" aria-label="プレイヤーカラー">${Object.entries(COLOR_NAMES).map(([c,n])=>`<option value="${c}" ${p.color===c?'selected':''}>${n}</option>`).join('')}</select></div>`).join('')}</div>
  <button class="primary" id="save-players">保存する</button>`;
}
function adminScreen(){return `<h1 class="screen-title">ゲーム設定</h1><div class="admin-grid"><div class="metric"><span>登録した旅の記録</span><strong>${db.stays.length} 件</strong></div><div class="metric"><span>日本版ポイント</span><div class="settings-row"><label>居住地域 <input id="home-points" type="number" min="0" value="${db.game.home_points}"> pt</label><label>居住地域以外 <input id="other-points" type="number" min="0" value="${db.game.other_points}"> pt</label></div><button class="secondary" id="save-settings">設定を保存</button><p class="screen-sub compact">世界版は国ごとに一律10ポイントです。</p></div><button class="danger danger-full" id="reset-all">旅行記録をすべて削除</button></div>`;}

function menuScreen(){return `<h1 class="screen-title">メニュー</h1><div class="menu-list"><button class="menu-item" data-route="setup">プレイヤー登録・変更 <span>›</span></button><button class="menu-item" data-route="rules">現在のルール <span>›</span></button><button class="menu-item" data-route="admin">ゲーム設定 <span>›</span></button></div>`}
function rulesScreen(){const rows=[['日本版','47都道府県が対象。居住県は対象外'],['日本版のポイント',`${db.game.home_points}pt（居住地域）／${db.game.other_points}pt（居住地域以外）`],['地域統一ボーナス','地域内の対象都道府県をすべて所有すると、その地域のポイントが1.5倍'],['世界版','日本を除く国単位で管理'],['世界版のポイント','全ての国で一律10pt。居住地ボーナス・地域統一ボーナスなし'],['領土の所有','同じ場所は最新の滞在日を採用。同日複数登録はブランク'],['旅行記録','プレイヤー・場所・滞在日・種別・証拠写真が必要'],['プレイヤー','最大6名。日本版と世界版で共通']];return `<h1 class="screen-title">ゲームルール</h1><p class="screen-sub">日本と世界、それぞれの旅のルール。</p><section class="rules-card">${rows.map(([k,v])=>`<div class="rule-row"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</section>`;}

function openSheet(html){closeSheet();document.body.insertAdjacentHTML('beforeend',`<div class="modal-back"><section class="sheet">${html}</section></div>`)}
function closeSheet(){document.querySelector('.modal-back')?.remove()}
async function savePlayers(){
  const used=new Set();
  try{
    for(const p of db.players){
      const name=document.querySelector(`[data-p-name="${p.id}"]`).value.trim()||p.name;
      const residence=document.querySelector(`[data-p-res="${p.id}"]`).value||null;
      const color=document.querySelector(`[data-p-color="${p.id}"]`).value;
      if(used.has(color))throw new Error('同じ色は複数のプレイヤーで使用できません。');
      used.add(color);await update('murano_travel_players',`id=eq.${p.id}`,{name,residence_prefecture:residence,color});
    }
    await refresh();render();alert('プレイヤー情報を保存しました。');
  }catch(e){alert(`保存できませんでした。\
${e.message}`)}
}

async function resetAll(){if(!confirm('全プレイヤーの旅行記録を削除します。この操作は取り消せません。よろしいですか？'))return;try{await remove('murano_travel_stays',`game_id=eq.${db.game.id}`);await refresh();route='map';render();alert('旅行記録を削除しました。プレイヤー設定は保持しています。')}catch(e){alert(`削除に失敗しました。\n${e.message}`)}}

document.addEventListener('click',async e=>{
  const mm=e.target.closest('[data-map-mode]');if(mm){mapMode=mm.dataset.mapMode;selectedPref='';if(mapMode==='world'){try{await ensureWorldData()}catch{alert('世界地図を読み込めませんでした。時間をおいて再度お試しください。')}}render();return}
  const wc=e.target.closest('[data-record-country]');if(wc){selectedPref=wc.dataset.recordCountry;closeSheet();route='record';render();return}
  const country=e.target.closest('.country-result');if(country){showCountry(country.dataset.country);return}
  if(e.target.id==='country-more'){const q=document.querySelector('#country-search');if(q)q.value='';const region=document.querySelector('#country-region');if(region)region.value='';const results=document.querySelector('#country-results');if(results)results.innerHTML=renderCountryResults(worldCatalog);e.target.hidden=true;return}
  if(e.target.matches('[data-world-zoom]')){const action=e.target.dataset.worldZoom;if(action==='reset'){fitWorldRegion(worldRegion)}else applyWorldZoom(action==='in'?1.45:1/1.45);return}
  const regionBtn=e.target.closest('[data-world-region]');if(regionBtn){worldRegion=regionBtn.dataset.worldRegion;document.querySelectorAll('[data-world-region]').forEach(b=>{const active=b===regionBtn;b.classList.toggle('active',active);b.setAttribute('aria-pressed',active?'true':'false')});fitWorldRegion(worldRegion);return}
  const r=e.target.closest('[data-route]');if(r){route=r.dataset.route;selectedPref='';render();return}
  if(e.target.closest('[data-close]')){closeSheet();return}
  const pl=e.target.closest('[data-player]');if(pl){showPlayer(pl.dataset.player);return}
  const rp=e.target.closest('[data-record-pref]');if(rp){selectedPref=rp.dataset.recordPref;closeSheet();route='record';render();return}
  const del=e.target.closest('[data-delete-stay]');if(del){
    if(!confirm('この旅行記録を削除しますか？'))return;
    try{await remove('murano_travel_stays',`id=eq.${del.dataset.deleteStay}`);await refresh();render()}catch(err){alert(`削除できませんでした。\
${err.message}`)}
    return
  }
  if(e.target.id==='confirm-record'){openRecordConfirm();return}
  if(e.target.id==='final-register'){await confirmPending();return}
  if(e.target.id==='save-players'){await savePlayers();return}
  if(e.target.id==='save-settings'){
    try{
      await update('murano_travel_games',`id=eq.${db.game.id}`,{home_points:Number(document.querySelector('#home-points').value)||0,other_points:Number(document.querySelector('#other-points').value)||0});
      await refresh();render();alert('ポイント設定を保存しました。');
    }catch(err){alert(`保存できませんでした。\
${err.message}`)}
    return
  }
  
  if(e.target.id==='reset-all'){await resetAll();return}
});
document.addEventListener('input',e=>{if(e.target.closest('#record-form'))updateRecordButton();if(e.target.id==='country-search')refreshCountryDirectory()});
document.addEventListener('change',e=>{if(e.target.id==='country-region')refreshCountryDirectory()});
document.addEventListener('change',e=>{if(e.target.id==='record-photo')handlePhotoChange(e.target);if(e.target.closest('#record-form'))setTimeout(updateRecordButton,0)});
setInterval(async()=>{if(document.hidden||loading||saveLock)return;try{await refresh();if(route==='map')updateMapColors();else if(route==='history')render()}catch{}},15000);
document.addEventListener('visibilitychange',async()=>{if(!document.hidden&&!loading&&!saveLock){try{await refresh();if(route==='map')updateMapColors();else render()}catch{}}});
if('serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
bootstrap();
