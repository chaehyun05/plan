(() => {
'use strict';
window.myPlanCloudBooted = true;
const {url:SUPABASE_URL='',key:SUPABASE_KEY=''}=window.MYPLAN_CONFIG||{};
function reason(e){
 const message=e?.message||String(e);
 if(message.includes('PGRST202')||message.includes('Could not find the function'))return 'Supabase에서 필요한 함수를 찾지 못했습니다. setup.sql 전체를 같은 프로젝트의 SQL Editor에서 실행하세요. 상세: '+message;
 if(message.includes('permission denied')||message.includes('42501'))return '데이터 접근 권한이 없습니다. setup.sql 전체를 다시 실행하세요. 상세: '+message;
 if(message.includes('Invalid API key')||message.includes('401'))return '프로젝트 주소와 공개 키가 맞는지 확인하세요. 상세: '+message;
 if(e?.name==='AbortError')return '서버 응답이 15초 이상 지연됐습니다. Supabase 프로젝트 상태와 인터넷 연결을 확인하고 다시 시도하세요.';
 if(message.includes('Failed to fetch')||message.includes('Load failed'))return '서버에 연결하지 못했습니다. 인터넷·차단 확장 프로그램·Supabase 프로젝트 상태를 확인하세요.';
 return message;
}
function createClient(url,key){return {rpc:async(name,args)=>{
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);
 try{const response=await fetch(url.replace(/\/$/,'')+'/rest/v1/rpc/'+name,{method:'POST',headers:{'apikey':key,'Content-Type':'application/json'},body:JSON.stringify(args),signal:controller.signal});
 const text=await response.text();let data;try{data=text?JSON.parse(text):null;}catch{throw Error('서버가 올바른 JSON을 반환하지 않았습니다. HTTP '+response.status);}
 if(!response.ok)throw Error((data?.code||response.status)+': '+(data?.message||text));
 return {data,error:null};
 }catch(e){return {data:null,error:Error(reason(e))};}finally{clearTimeout(timeout);}
 }};}
const $=id=>document.getElementById(id),status=s=>$('cloud-status').textContent=s;
// 링크로 불러오기: 주소 끝 #import=<gzip+base64url JSON>&room=<기록방 이름>. # 뒤라 서버로 가지 않고, 불러오기 전 확인 창이 떠요.
const linkImport=(()=>{const m=/^#import=([A-Za-z0-9_-]+)(?:&room=([^&]*))?$/.exec(location.hash);if(!m)return null;history.replaceState(null,'',location.pathname+location.search);let room=null;try{room=m[2]?decodeURIComponent(m[2]).normalize('NFC').trim():null;}catch{}return {data:m[1],room:room||null,done:false};})();
async function runLinkImport(){if(!linkImport||linkImport.done||!window.myPlanImportText)return;linkImport.done=true;let text;try{let s=linkImport.data.replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';const bin=Uint8Array.from(atob(s),c=>c.charCodeAt(0));text=await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).text();}catch{alert('링크의 계획을 읽지 못했어요. 파일로 불러와 주세요.');return;}window.myPlanImportText(text);}
const keys=['myplan-data-v2','myplan-meals-v1','myplan-habits-v1','myplan-routine-v1','myplan-ledger-v1'],rawSet=Storage.prototype.setItem;
const collect=()=>Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)]));
let client,roomKey,revision=0,dirty=false,saving=false,loaded=false,blocked=false,timer,deleting=false;
const normalized=s=>s.normalize('NFC').trim();
async function hash(s){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('myplan-room-v1:'+s)))).map(b=>b.toString(16).padStart(2,'0')).join('');}
function validate(p){if(!p||typeof p!=='object'||Array.isArray(p))throw Error('클라우드 기록 형식 오류');for(const k of keys){if((k==='myplan-habits-v1'||k==='myplan-routine-v1'||k==='myplan-ledger-v1')&&p[k]===undefined)p[k]=null;if(p[k]!==null&&typeof p[k]!=='string')throw Error('기록 형식 오류');if(p[k]!==null)JSON.parse(p[k]);}return p;}
function script(src){return new Promise((ok,no)=>{const s=document.createElement('script');s.src=src+'?v=20261123total1';s.onload=ok;s.onerror=()=>no(Error(src+' 파일을 불러오지 못했습니다. GitHub 저장소 첫 화면에 이 파일이 있는지 확인하세요.'));document.body.appendChild(s);});}
function cache(){if(roomKey)rawSet.call(localStorage,'room-cache-'+roomKey,JSON.stringify(collect()));}
async function save(){if(!dirty||!loaded||blocked||saving||deleting)return;saving=true;const payload=collect();status('클라우드 저장 중…');try{const {data,error}=await client.rpc('save_shared_planner',{p_key:roomKey,p_payload:payload,p_expected:revision});if(error)throw error;revision=data;dirty=JSON.stringify(payload)!==JSON.stringify(collect());status(dirty?'추가 변경 저장 대기 중…':'클라우드 저장 완료');if(dirty)timer=setTimeout(save,800);}catch(e){if(e.message.includes('CONFLICT')){blocked=true;$('cloud-reload').hidden=false;status('다른 기기 변경과 충돌했습니다. 현재 기록을 백업한 뒤 최신 기록을 불러오세요.');}else status('저장 실패: '+e.message+' · 현재 기록을 백업하세요.');}finally{saving=false;}}
Storage.prototype.setItem=function(k,v){rawSet.call(this,k,v);if(this===localStorage&&keys.includes(k)&&loaded&&!deleting){cache();dirty=true;clearTimeout(timer);timer=setTimeout(save,900);}};
window.addEventListener('online',save);window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
$('cloud-reload').onclick=()=>{if(dirty&&!confirm('미저장 변경을 버리고 최신 기록을 불러올까요? 먼저 백업하세요.'))return;dirty=false;location.reload();};
$('cloud-logout').onclick=async()=>{await save();if(dirty||saving){status('미저장 변경이 있습니다. 먼저 백업 또는 저장하세요.');return;}cache();localStorage.removeItem('myplan-room-name');for(const k of keys)localStorage.removeItem(k);localStorage.removeItem('myplan-data-v1');location.reload();};
function clearCurrentLocal(){localStorage.removeItem('myplan-room-name');localStorage.removeItem('room-cache-'+roomKey);for(const k of keys)localStorage.removeItem(k);localStorage.removeItem('myplan-data-v1');}
$('cloud-delete').onclick=()=>{if(saving){status('저장 중입니다. 잠시 후 다시 눌러주세요.');return;}$('delete-password').value='';$('delete-error').textContent='';$('delete-also').checked=false;$('delete-also-wrap').hidden=true;$('delete-also-note').hidden=false;$('delete-also-note').textContent='같은 이름의 YEAR 기록방이 있는지 확인하는 중…';const nm=localStorage.getItem('myplan-room-name');(window.MyRooms&&window.MyRooms.roomExists?window.MyRooms.roomExists('year',nm):Promise.resolve(false)).then(yes=>{if(!$('delete-dialog').open)return;$('delete-also-wrap').hidden=!yes;$('delete-also-note').hidden=yes;$('delete-also-note').textContent='같은 이름의 YEAR 기록방은 없어요.';}).catch(()=>{$('delete-also-note').textContent='같은 이름의 YEAR 기록방은 지워지지 않아요.';});$('delete-dialog').showModal();};
$('delete-cancel').onclick=()=>$('delete-dialog').close();
$('delete-form').onsubmit=async e=>{e.preventDefault();if(saving||deleting)return;const password=$('delete-password').value;if(!password){return;}const roomNm=localStorage.getItem('myplan-room-name'),alsoY=$('delete-also').checked&&!$('delete-also-wrap').hidden;if(!confirm(alsoY?`"${roomNm}" 기록방을 PLAN과 YEAR 둘 다 정말 삭제할까요?\n(주간 계획·식단·습관·루틴·가계부 + 연도 계획·할 일·시험)`:'현재 기록방의 모든 기록을 정말 삭제할까요? 삭제 후 이름 입력 화면으로 돌아갑니다.'))return;deleting=true;clearTimeout(timer);$('delete-form').querySelector('button[type=submit]').disabled=true;
try{const {error}=await client.rpc('delete_shared_planner',{p_key:roomKey,p_password:password,p_expected:revision});if(error)throw error;dirty=false;let yMsg='';if(alsoY){try{await window.MyRooms.deleteRoom('year',roomNm,password);yMsg=' YEAR 기록방도 같이 지웠어요.';}catch(x){yMsg=' YEAR 기록방은 지우지 못했어요: '+(String(x.message).includes('CONFLICT')?'YEAR가 다른 곳에서 막 바뀌었어요. YEAR에서 따로 지워 주세요.':x.message);}}try{window.MyRooms&&window.MyRooms.dropSite&&window.MyRooms.dropSite(localStorage.getItem('myplan-room-name'),'plan')}catch(_){}try{tabsSet(tabsGet().filter(x=>x!==localStorage.getItem('myplan-room-name')));}catch(_){}clearCurrentLocal();$('delete-dialog').close();alert('습관 기록을 포함한 기록을 삭제했습니다. 같은 이름으로 다시 들어가면 빈 기록으로 시작합니다.'+yMsg);location.reload();}
catch(e){$('delete-error').textContent=e.message.includes('WRONG_PASSWORD')?'비밀번호가 틀렸습니다.':e.message.includes('CONFLICT')?'다른 기기에서 기록이 변경됐습니다. 최신 기록을 불러온 후 다시 삭제하세요.':'삭제 실패: '+e.message;}
finally{deleting=false;$('delete-form').querySelector('button[type=submit]').disabled=false;$('delete-password').value='';if(dirty&&!blocked)timer=setTimeout(save,1000);}};
async function open(name){if(loaded)return;name=normalized(name);if(name.length<2||name.length>80){status('기록방 이름은 2~80자로 입력하세요.');return;}$('cloud-form').querySelector('button').disabled=true;try{roomKey=await hash(name);status('기록방 불러오는 중…');const {data,error}=await client.rpc('read_shared_planner',{p_key:roomKey});if(error)throw error;let payload=data?validate(data.payload):Object.fromEntries(keys.map(k=>[k,null]));revision=data?data.revision:0;
if(data?.cleared)localStorage.removeItem('room-cache-'+roomKey);
const local=localStorage.getItem('room-cache-'+roomKey);if(local){const cached=validate(JSON.parse(local));if(JSON.stringify(cached)!==JSON.stringify(payload)&&confirm('이 기기에 클라우드와 다른 기록이 있습니다. 로컬 기록을 먼저 열어 백업할까요? 취소하면 클라우드 기록을 불러옵니다.')){payload=cached;blocked=true;$('cloud-reload').hidden=false;}}
for(const k of keys){if(payload[k]===null)localStorage.removeItem(k);else rawSet.call(localStorage,k,payload[k]);}localStorage.removeItem('myplan-data-v1');rawSet.call(localStorage,'myplan-room-name',name);{const tr=$('title-room');if(tr){tr.textContent=name;tr.title='기록방: '+name;tr.hidden=false;}}window.MyRooms&&window.MyRooms.remember(name);tabAdd(name);
document.body.classList.add('auth-ready');await script('script.js');await script('meal.js');await script('ledger.js');await script('presets.js');await script('page-actions.js');loaded=true;renderTabs();const hf=document.getElementById('habit-frame');if(hf)hf.src='habits.html?v=23fix';const rf=document.getElementById('routine-frame');if(rf)rf.src='routine.html?v=donelast1';cache();window.dispatchEvent(new Event('resize'));$('cloud-form').hidden=true;$('cloud-logout').hidden=false;$('cloud-rename').hidden=false;$('cloud-delete').hidden=false;status(name+(blocked?' · 로컬 복구 모드. 백업 후 최신 기록을 불러오세요.':' · 연결됨.'+(name.length<8?' (이름이 짧아 남이 짐작하기 쉬워요. 긴 이름의 새 방으로 옮기는 걸 권해요.)':'')));if((!data||window.myPlanSeeded||window.myPlanScheduleCleaned)&&!blocked){dirty=true;save();}if(!blocked)runLinkImport();
}catch(e){if(!loaded)document.body.classList.remove('auth-ready');status('열기 실패: '+reason(e));}finally{$('cloud-form').querySelector('button').disabled=false;}}
$('cloud-form').onsubmit=e=>{e.preventDefault();if(client)open($('room-name').value);};
try{if(!SUPABASE_URL||!SUPABASE_KEY||SUPABASE_URL.includes('YOUR_PROJECT'))throw Error('먼저 supabase-config.js를 설정하세요. 시작안내.txt를 참고하세요.');if(location.protocol==='file:')throw Error('다운로드한 HTML이 아니라 GitHub Pages의 https 사이트 주소로 열어주세요.');client=createClient(SUPABASE_URL,SUPABASE_KEY);status('연결 준비 완료 · 기록방 이름을 2자 이상 입력하세요.');const name=linkImport?.room||localStorage.getItem('myplan-room-name');if(name){$('room-name').value=name;open(name);}else if(linkImport)status('기록방을 열면 링크의 계획을 불러와요.');}catch(e){status(e.message);}


/* ---------- 기록방 탭: 연 기록방들을 브라우저 탭처럼 + 기록방 전체 복제 ---------- */
const TABS='myplan-open-tabs';
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function tabsGet(){try{const a=JSON.parse(localStorage.getItem(TABS)||'[]');return Array.isArray(a)?a.filter(x=>typeof x==='string').slice(0,20):[];}catch{return [];}}
function tabsSet(a){try{rawSet.call(localStorage,TABS,JSON.stringify(a));}catch{}}
function curRoom(){return loaded?localStorage.getItem('myplan-room-name')||'':'';}
function tabAdd(n){const a=tabsGet();if(!a.includes(n)){a.push(n);tabsSet(a);}renderTabs();}
function tabDrop(n){tabsSet(tabsGet().filter(x=>x!==n));renderTabs();}
function renderTabs(){
 const bar=$('room-tabs');if(!bar)return;const a=tabsGet(),cur=curRoom();
 if(cur&&!a.includes(cur))a.push(cur);
 bar.hidden=!a.length;
 bar.innerHTML='<div class="rt-list" role="tablist" aria-label="열어 둔 기록방">'+a.map(n=>{const on=n===cur;return `<div class="rt-tab${on?' on':''}"><button type="button" class="rt-name" role="tab" aria-selected="${on}" data-rt-go="${esc(n)}" title="${esc(n)}">${esc(n)}</button><button type="button" class="rt-x" data-rt-close="${esc(n)}" aria-label="${esc(n)} 탭 닫기" title="탭 닫기 (기록은 그대로)">×</button></div>`;}).join('')+
  `<button type="button" class="rt-plus${cur?'':' on'}" data-rt-new aria-label="다른 기록방 열기" title="다른 기록방 열기">＋</button></div>`+
  (cur?'<button type="button" class="btn rt-dup" data-rt-dup aria-label="기록방 복제">⧉ <span class="rt-dup-txt">기록방 </span>복제</button>':'');
 const list=bar.querySelector('.rt-list'),on=list&&list.querySelector('.rt-tab.on');
 if(on&&(on.offsetLeft+on.offsetWidth>list.scrollLeft+list.clientWidth||on.offsetLeft<list.scrollLeft))list.scrollLeft=on.offsetLeft-8;
}
// 다른 기록방으로: 지금 방을 저장한 뒤 이름만 바꿔서 다시 열기 (페이지 새로 불러옴)
async function leaveFor(next){
 if(loaded){clearTimeout(timer);for(let i=0;i<40&&saving;i++)await new Promise(r=>setTimeout(r,100));if(dirty&&!blocked)await save();
  if(dirty||saving){status('저장되지 않은 변경이 있어요. 저장이 끝난 뒤 다시 눌러 주세요.');return false;}cache();}
 for(const k of keys)localStorage.removeItem(k);localStorage.removeItem('myplan-data-v1');
 if(next)rawSet.call(localStorage,'myplan-room-name',next);else localStorage.removeItem('myplan-room-name');
 dirty=false;loaded=false;location.hash='';location.reload();return true;
}
document.addEventListener('click',async e=>{
 const bar=$('room-tabs');if(!bar||!bar.contains(e.target))return;
 const go=e.target.closest('[data-rt-go]');if(go){const n=go.dataset.rtGo;if(n!==curRoom())leaveFor(n);return;}
 const x=e.target.closest('[data-rt-close]');
 if(x){const n=x.dataset.rtClose,a=tabsGet();if(n!==curRoom())return tabDrop(n);const i=a.indexOf(n),next=a[i+1]||a[i-1];
  if(!next){status('마지막 탭은 닫을 수 없어요. 나가려면 [기록방 나가기]를 누르세요.');return;}
  tabsSet(a.filter(v=>v!==n));if(!(await leaveFor(next)))renderTabs();return;}
 if(e.target.closest('[data-rt-new]')){if(curRoom())leaveFor(null);else $('room-name')&&$('room-name').focus();return;}
 if(e.target.closest('[data-rt-dup]'))openDup();
});
function openDup(){
 const src=curRoom();if(!src)return;const d=$('dup-dialog');
 $('dup-src').textContent=src;let name=src+' 복사본',n=2;while(tabsGet().includes(name))name=`${src} 복사본 ${n++}`;
 $('dup-name').value=name;$('dup-error').textContent='';d.showModal();setTimeout(()=>{$('dup-name').focus();$('dup-name').select();},30);
}
$('dup-cancel').onclick=()=>$('dup-dialog').close();
$('dup-dialog').addEventListener('click',e=>{if(e.target===$('dup-dialog'))$('dup-dialog').close();});
$('dup-form').onsubmit=async e=>{e.preventDefault();const btn=$('dup-form').querySelector('button[type=submit]');btn.disabled=true;$('dup-error').textContent='';
 try{const name=normalized($('dup-name').value);if(name.length<2||name.length>80)throw Error('기록방 이름은 2~80자로 입력하세요.');
  clearTimeout(timer);for(let i=0;i<40&&saving;i++)await new Promise(r=>setTimeout(r,100));if(dirty&&!blocked)await save();
  const k=await hash(name);if(k===roomKey)throw Error('지금 기록방과 같은 이름이에요.');
  const {data:ex,error:er}=await client.rpc('read_shared_planner',{p_key:k});if(er)throw er;
  if(ex&&ex.payload&&keys.some(key=>ex.payload[key]!=null))throw Error('이미 있는 기록방 이름이에요. 다른 이름을 써 주세요.');
  const payload=collect();const {error}=await client.rpc('save_shared_planner',{p_key:k,p_payload:payload,p_expected:ex?ex.revision:0});if(error)throw error;
  rawSet.call(localStorage,'room-cache-'+k,JSON.stringify(payload));
  window.MyRooms&&window.MyRooms.remember(name);
  const a=tabsGet();if(!a.includes(name))a.splice(Math.max(0,a.indexOf(curRoom()))+1,0,name);tabsSet(a);
  $('dup-dialog').close();await leaveFor(name);
 }catch(err){$('dup-error').textContent='복제하지 못했어요: '+reason(err);}finally{btn.disabled=false;}};
renderTabs();

/* ---------- 기록방 이름 바꾸기 ---------- */
$('cloud-rename').onclick=()=>{const cur=curRoom();if(!cur)return;$('ren-old').textContent=cur;$('ren-name').value=cur;$('ren-error').textContent='';$('ren-dialog').showModal();setTimeout(()=>{$('ren-name').focus();$('ren-name').select();},30);};
$('ren-cancel').onclick=()=>$('ren-dialog').close();
$('ren-dialog').addEventListener('click',e=>{if(e.target===$('ren-dialog'))$('ren-dialog').close();});
$('ren-form').onsubmit=async e=>{e.preventDefault();const R=window.MyRooms,oldN=curRoom(),newN=normalized($('ren-name').value),err=t=>{$('ren-error').textContent=t;};
 if(newN.length<2||newN.length>80)return err('기록방 이름은 2~80자로 입력하세요.');
 if(newN===oldN){$('ren-dialog').close();return;}
 if(!R||!R.moveRoom)return err('잠시 후 다시 시도해 주세요.');
 const btn=$('ren-submit');btn.disabled=true;err('');
 try{clearTimeout(timer);for(let i=0;i<40&&saving;i++)await new Promise(r=>setTimeout(r,100));if(dirty&&!blocked)await save();
  if(dirty||saving)throw Error('저장되지 않은 변경이 있어요. 저장이 끝난 뒤 다시 해 주세요.');
  const also=$('ren-also').checked&&await R.roomExists('year',oldN);
  if(!await R.nameFree('plan',newN))throw Error(`"${newN}"은(는) 이미 있는 PLAN 기록방 이름이에요.`);
  if(also&&!await R.nameFree('year',newN))throw Error(`"${newN}"은(는) 이미 있는 YEAR 기록방 이름이에요. YEAR는 빼고 바꾸려면 체크를 끄세요.`);
  await R.moveRoom('plan',oldN,newN);
  let note='';
  if(also){try{await R.moveRoom('year',oldN,newN);note=' (YEAR도 같이)';}catch(x){note=' — YEAR는 못 바꿨어요: '+x.message;}try{if(localStorage.getItem('myyear-room-name')===oldN)rawSet.call(localStorage,'myyear-room-name',newN);const yt=JSON.parse(localStorage.getItem('myyear-open-tabs')||'[]');if(Array.isArray(yt))rawSet.call(localStorage,'myyear-open-tabs',JSON.stringify(yt.map(x=>x===oldN?newN:x)));}catch(_){}}
  tabsSet(tabsGet().map(x=>x===oldN?newN:x).filter((x,i,a)=>a.indexOf(x)===i));
  R.rename(oldN,newN);
  try{sessionStorage.setItem('myplan-renamed',`기록방 이름을 "${newN}"(으)로 바꿨어요${note}`);}catch(_){}
  $('ren-dialog').close();dirty=false;loaded=false;try{localStorage.removeItem('room-cache-'+roomKey);}catch(_){}await leaveFor(newN);
 }catch(x){err('바꾸지 못했어요: '+reason(x));}finally{btn.disabled=false;}};
try{const m=sessionStorage.getItem('myplan-renamed');if(m){sessionStorage.removeItem('myplan-renamed');setTimeout(()=>status(m),1500);}}catch(_){}

/* 날짜·달 칸: 연도를 4자리까지만 (브라우저 기본은 6자리까지 쳐짐) */
(() => {
  const fix = (el) => {
    if (!el || el.dataset.yfix) return; el.dataset.yfix = '1';
    if (el.type === 'month') { if (!el.min) el.min = '2000-01'; if (!el.max) el.max = '2099-12'; }
    else if (el.type === 'date') { if (!el.min) el.min = '2000-01-01'; if (!el.max) el.max = '2099-12-31'; }
  };
  const all = (root) => root.querySelectorAll?.('input[type=date], input[type=month]').forEach(fix);
  all(document);
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches?.('input[type=date], input[type=month]')) fix(n); all(n); } }).observe(document.documentElement, { childList: true, subtree: true });
  // 그래도 이상한 연도가 들어가면 비우고 알려 줌
  document.addEventListener('change', (e) => {
    const el = e.target; if (!el.matches?.('input[type=date], input[type=month]') || !el.value) return;
    const y = Number(el.value.slice(0, 4));
    if (!(y >= 2000 && y <= 2099) || el.value.length > (el.type === 'month' ? 7 : 10)) { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); ((t)=>status(t))('연도는 2000~2099년 사이 4자리로 넣어 주세요'); }
  }, true);
})();
})();
