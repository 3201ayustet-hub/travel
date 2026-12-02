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
let mapMode='japan'; let worldFeatures=null; let worldCatalog=[]; let worldView=null;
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
let route='map',selectedPref='',photoData='',photoName='',pending=null,photoLoadToken=0;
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
function recordCode(s){return s.territory_code||s.prefecture_code}
function modeStays(mode=mapMode){return db.stays.filter(s=>recordMode(s)===mode)}
function countryCode(f){const p=f.properties||{};return [p.ISO_A3,p.ADM0_A3,p.SOV_A3].find(x=>x&&x!=='-99')||null}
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
  <section class="map-intro"><div><span class="section-kicker">YOUR TRAVEL ATLAS</span><h1>${mapMode==='japan'?'日本の旅を、塗り重ねよう':'世界へ、旅の足跡を広げよう'}</h1><p>${mapMode==='japan'?'47都道府県の旅の記録と領土をひと目で。':'世界194か国の旅の記録と領土をひと目で。'}</p></div><div class="atlas-count"><strong>${count}</strong><span>${mapMode==='japan'?'都道府県':'か国'}</span></div></section>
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
    const res=await fetch(MAP_URL);if(!res.ok)throw new Error('map');
    el.innerHTML=await res.text();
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
async function ensureWorldData(){
  await loadWorldCatalog();
  if(!worldFeatures){
    const r=await fetch(WORLD_URL);if(!r.ok)throw new Error('world map');
    const g=await r.json();worldFeatures=g.features||[];
  }
  const allowed=new Set(worldCatalog.map(x=>x.code));
  worldFeatures=worldFeatures.filter(f=>allowed.has(countryCode(f)));
}
function naturalEarthPoint(lon,lat){
  const lambda=lon*Math.PI/180,phi=lat*Math.PI/180;
  const x=0.8707*lambda*(0.5+Math.sqrt(Math.max(0,1-Math.cos(phi))));
  const y=1.007226*phi;
  return [x,y];
}
function geometryPath(geometry,project,width,height){
  const rings=[];
  const addRing=ring=>{
    let d='',prev=null;
    for(const point of ring){
      const [x,y]=project(point[0],point[1]);
      const split=prev&&Math.abs(point[0]-prev[0])>180;
      d+=`${!prev||split?'M':'L'}${x.toFixed(2)},${y.toFixed(2)} `;
      prev=point;
    }
    if(d)d+='Z ';rings.push(d);
  };
  const addPolygon=poly=>poly.forEach(addRing);
  if(geometry.type==='Polygon')addPolygon(geometry.coordinates);
  else if(geometry.type==='MultiPolygon')geometry.coordinates.forEach(addPolygon);
  return rings.join('');
}
async function loadWorldMap(el){
  await ensureWorldData();
  const directory=document.querySelector('.country-directory');if(directory)directory.outerHTML=worldDirectory();
  const width=1200,height=620,pad=18;
  const project=(lon,lat)=>{
    const [x,y]=naturalEarthPoint(lon,Math.max(-85,Math.min(85,lat)));
    const sx=(x+2.75)/(5.5)*(width-pad*2)+pad;
    const sy=(1.58-y)/(3.16)*(height-pad*2)+pad;
    return [sx,sy];
  };
  const o=owners('world');
  const paths=worldFeatures.map(f=>{
    const code=countryCode(f),info=countryInfo(code);if(!info)return '';
    const v=o[code],color=v?.type==='owned'?COLORS[db.players.find(p=>p.id===v.playerId)?.color]||'#f8f6f0':v?.type==='blank'?'#c9c8c2':'#f8f6f0';
    const d=geometryPath(f.geometry,project,width,height);
    return `<path class="world-country" data-country="${esc(code)}" d="${d}" fill="${color}" stroke="#aaa99f" stroke-width="1.05" vector-effect="non-scaling-stroke" fill-rule="evenodd" tabindex="0" role="button" aria-label="${esc(info.name)}"><title>${esc(info.name)}</title></path>`;
  }).join('');
  el.innerHTML=`<div class="world-map-tools"><button type="button" data-world-zoom="out" aria-label="縮小">−</button><button type="button" data-world-zoom="reset" aria-label="全体表示">全体</button><button type="button" data-world-zoom="in" aria-label="拡大">＋</button></div><svg id="world-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="世界地図">${paths}</svg>`;
  el.querySelectorAll('[data-country]').forEach(n=>{
    n.addEventListener('click',()=>showCountry(n.dataset.country));
    n.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();showCountry(n.dataset.country)}});
  });
  worldView={x:0,y:0,w:width,h:height,base:{x:0,y:0,w:width,h:height}};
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
  const svg=document.querySelector('#world-svg');if(!svg||!worldView)return;
  const v=worldView,centerX=v.x+v.w/2,centerY=v.y+v.h/2;
  const w=Math.max(280,Math.min(1200,v.w/factor)),h=w*(620/1200);
  v.w=w;v.h=h;v.x=centerX-w/2;v.y=centerY-h/2;
  v.x=Math.max(0,Math.min(1200-v.w,v.x));v.y=Math.max(0,Math.min(620-v.h,v.y));
  svg.setAttribute('viewBox',`${v.x} ${v.y} ${v.w} ${v.h}`);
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
function readAsDataURL(blob){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(new Error('画像ファイルを読み込めませんでした'));
    reader.onload=()=>resolve(String(reader.result||''));
    reader.readAsDataURL(blob);
  });
}
async function decodePhotoFile(file){
  // Android ChromeではcreateImageBitmapの方が写真の向き(EXIF)を扱いやすい。
  if(typeof createImageBitmap==='function'){
    try{
      const bitmap=await createImageBitmap(file,{imageOrientation:'from-image'});
      if(bitmap.width&&bitmap.height)return bitmap;
      bitmap.close?.();
    }catch{}
    try{
      const bitmap=await createImageBitmap(file);
      if(bitmap.width&&bitmap.height)return bitmap;
      bitmap.close?.();
    }catch{}
  }
  // Safari/古いAndroid WebView向けの互換フォールバック。
  const source=await readAsDataURL(file);
  return await new Promise((resolve,reject)=>{
    const img=new Image();
    img.onload=()=>img.naturalWidth&&img.naturalHeight?resolve(img):reject(new Error('画像サイズを取得できません'));
    img.onerror=()=>reject(new Error('この画像形式をブラウザで読み込めません。JPEG形式で保存し直してお試しください'));
    img.src=source;
  });
}
async function compressImage(file){
  if(!file||!file.size)throw new Error('画像ファイルが空です');
  if(file.size>20*1024*1024)throw new Error('写真は20MB以下のものを選択してください');
  const image=await decodePhotoFile(file);
  const width=image.width||image.naturalWidth,height=image.height||image.naturalHeight;
  if(!width||!height)throw new Error('画像のサイズを読み取れませんでした');
  const max=1000,scale=Math.min(1,max/Math.max(width,height));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(width*scale));
  canvas.height=Math.max(1,Math.round(height*scale));
  const context=canvas.getContext('2d');
  if(!context)throw new Error('写真の変換に対応していないブラウザです');
  context.drawImage(image,0,0,canvas.width,canvas.height);
  image.close?.();
  // toBlobはAndroid端末でtoDataURLよりメモリ負荷を抑えやすい。
  const blob=await new Promise(resolve=>{
    try{canvas.toBlob(resolve,'image/jpeg',0.72)}catch{resolve(null)}
  });
  if(blob&&blob.size)return readAsDataURL(blob);
  const fallback=canvas.toDataURL('image/jpeg',0.72);
  if(!fallback||fallback==='data:,')throw new Error('写真をJPEGに変換できませんでした');
  return fallback;
}
async function handlePhotoChange(input){
  const token=++photoLoadToken;
  const f=input.files?.[0],name=document.querySelector('#photo-name'),preview=document.querySelector('#photo-preview');
  photoData='';
  if(!f){photoName='';if(name)name.textContent='未選択';if(preview)preview.innerHTML='';updateRecordButton();return}
  photoName=f.name||'選択した写真';
  if(name)name.textContent='写真を読み込み中…';
  if(preview)preview.innerHTML='<p class="muted">写真を準備しています…</p>';
  updateRecordButton();
  try{
    const result=await compressImage(f);
    if(token!==photoLoadToken)return;
    photoData=result;
    if(name)name.textContent=photoName;
    if(preview)preview.innerHTML=`<img class="preview" src="${photoData}" alt="証拠写真プレビュー">`;
  }catch(error){
    if(token!==photoLoadToken)return;
    photoData='';
    if(name)name.textContent='読み込み失敗';
    if(preview)preview.innerHTML='';
    alert(`写真を読み込めませんでした。\n${error?.message||'別の写真を選択してください。'}`);
  }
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
  if(!pending||saveLock)return;
  saveLock=true;
  const button=document.querySelector('#final-register');
  if(button){button.disabled=true;button.textContent='登録中…'}
  try{
    const d=pending,mode=mapMode;
    if(!db.game?.id)throw new Error('ゲーム情報を読み込めません。画面を再読み込みしてください。');
    if(!d.photo||!d.photo.startsWith('data:image/jpeg;base64,'))throw new Error('写真の準備が完了していません。写真を選び直してください。');
    if(!d.date||d.date>today())throw new Error('滞在日を確認してください。未来の日付は登録できません。');
    const rows=await insert('murano_travel_stays',{
      game_id:db.game.id,player_id:d.playerId,
      prefecture_code:mode==='japan'?d.prefecture:'00',
      map_type:mode,territory_code:d.prefecture,
      stay_date:d.date,stay_type:d.type,photo_path:d.photo,
      comment:d.comment||null
    });
    if(!Array.isArray(rows)||!rows.length)throw new Error('保存結果を確認できませんでした。画面を再読み込みして履歴をご確認ください。');
    pending=null;photoData='';photoName='';selectedPref='';photoLoadToken++;
    closeSheet();
    await refresh();
    route='history';render();
    alert('旅行記録を登録しました。');
  }catch(e){
    console.error('Murano travel record save failed:',e);
    const raw=String(e?.message||e);
    let detail=raw;
    if(/row-level security|violates row-level/i.test(raw))detail='データベースの保存権限で拒否されました。管理者にSupabaseの保存ポリシー確認を依頼してください。';
    else if(/invalid input syntax for type date/i.test(raw))detail='日付の形式が正しくありません。日付を選び直してください。';
    else if(/foreign key/i.test(raw))detail='プレイヤー情報が更新されています。画面を再読み込みしてから再登録してください。';
    else if(/payload too large|request entity too large/i.test(raw))detail='写真のデータが大きすぎます。別の写真を選択してください。';
    alert(`登録できませんでした。\n${detail}`);
    if(button){button.disabled=false;button.textContent='登録する'}
  }finally{saveLock=false}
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
  if(e.target.matches('[data-world-zoom]')){const action=e.target.dataset.worldZoom;applyWorldZoom(action==='in'?1.45:action==='out'?1/1.45:1);if(action==='reset'){const svg=document.querySelector('#world-svg');if(svg)svg.setAttribute('viewBox','0 0 1200 620');if(worldView)worldView={...worldView,x:0,y:0,w:1200,h:620};}return}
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
setInterval(async()=>{if(document.hidden||loading||saveLock)return;try{await refresh();if(route==='map'||route==='history')render()}catch{}},5000);
document.addEventListener('visibilitychange',async()=>{if(!document.hidden&&!loading&&!saveLock){try{await refresh();render()}catch{}}});
if('serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
bootstrap();
