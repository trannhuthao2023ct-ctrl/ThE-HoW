import { Game3D } from './game3d.js';

const $ = id => document.getElementById(id);
const screens = ['authScreen','lobbyScreen','roomScreen','gameScreen'];
const MAP_NAMES = Game3D.mapLabels;
const state = { token:localStorage.getItem('bh3d_token')||'', user:null, socket:null, room:null, players:[], you:null,
  authMode:'login', game:null, input:{x:0,z:0,sprint:false,crouch:false,prone:false}, keys:new Set(),
  joystickPointer:null, cameraPointer:null, fireTimer:null, aim:false, jump:false, lastInputSend:0, outfit:{body:'#537baf',accent:'#d8b36b',hair:'#292b35'} };

function showScreen(id){screens.forEach(s=>$(s).classList.toggle('hidden',s!==id));}
function toast(message){const el=$('toast');el.textContent=message;el.classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove('show'),2700);}
async function api(url,options={}){
  const headers={'Content-Type':'application/json',...(options.headers||{})};if(state.token)headers.Authorization=`Bearer ${state.token}`;
  const response=await fetch(url,{...options,headers});let data={};try{data=await response.json();}catch{}
  if(!response.ok)throw new Error(data.error||'Có lỗi xảy ra.');return data;
}
function setAuthMode(mode){state.authMode=mode;const login=mode==='login';$('loginTab').classList.toggle('active',login);$('registerTab').classList.toggle('active',!login);
  $('displayNameWrap').classList.toggle('hidden',login);$('emailWrap').classList.toggle('hidden',login);$('identifierWrap').classList.toggle('hidden',!login);
  $('authSubmit').innerHTML=login?'VÀO GAME <span>→</span>':'TẠO TÀI KHOẢN <span>→</span>';$('password').autocomplete=login?'current-password':'new-password';}
$('loginTab').addEventListener('click',()=>setAuthMode('login'));$('registerTab').addEventListener('click',()=>setAuthMode('register'));
$('authForm').addEventListener('submit',async e=>{
  e.preventDefault();const mode=state.authMode;const body=mode==='login'?{identifier:$('identifier').value,password:$('password').value}:{username:$('identifier').value,email:$('email').value,password:$('password').value,displayName:$('displayName').value||$('identifier').value};
  const button=$('authSubmit');button.disabled=true;
  try{const data=await api(`/api/auth/${mode}`,{method:'POST',body:JSON.stringify(body)});state.token=data.token;state.user=data.user;localStorage.setItem('bh3d_token',state.token);await enterLobby();}
  catch(err){toast(err.message);}finally{button.disabled=false;}
});

async function loadMe(){const data=await api('/api/auth/me');state.user=data.user;state.outfit=data.user.outfit||state.outfit;}
async function enterLobby(){
  showScreen('lobbyScreen');renderProfile();connectSocket();refreshRooms();
}
function renderProfile(){if(!state.user)return;$('welcomeName').textContent=state.user.displayName;$('coinCount').textContent=state.user.coins.toLocaleString('vi-VN');$('avatarInitial').textContent=(state.user.displayName||'H').slice(0,1).toUpperCase();}
function connectSocket(){
  if(state.socket){state.socket.disconnect();state.socket=null;}
  state.socket=io({auth:{token:state.token}});
  state.socket.on('connect',()=>{state.socket.emit('room:list');});
  state.socket.on('connect_error',err=>toast(err.message||'Không kết nối được máy chủ.'));
  state.socket.on('app:error',data=>toast(data?.message||'Có lỗi.'));
  state.socket.on('room:list',rooms=>renderRooms(rooms||[]));
  state.socket.on('room:created',data=>{if(data?.code)toast(`Đã tạo phòng ${data.code}`);});
  state.socket.on('room:joined',data=>{state.roomId=data.roomId;showScreen('roomScreen');});
  state.socket.on('room:left',()=>{state.room=null;state.players=[];state.you=null;disposeGame();showScreen('lobbyScreen');refreshRooms();});
  state.socket.on('room:update',data=>handleRoomUpdate(data));
  state.socket.on('match:start',data=>startMatch(data));
  state.socket.on('match:clock',data=>{if($('matchTimer'))$('matchTimer').textContent=formatTime(data.timeLeft);$('aliveCount').textContent=data.aliveHiders;});
  state.socket.on('match:ended',data=>{showMatchResult(data);loadMe().then(renderProfile).catch(()=>{});});
  state.socket.on('combat:hit',data=>{if(data.target===state.user?.id){toast(`Bị trúng đạn! -${data.damage} HP`);updateHealth(data.hp);}else if(data.by===state.user?.id&&data.target){toast(`Bắn trúng! -${data.damage} HP`);}});
  state.socket.on('combat:caught',data=>{if(data.target===state.user?.id)toast('Bạn đã bị bắt!');else if(data.by===state.user?.id)toast('Đã bắt được một người trốn!');});
  state.socket.on('player:ammo',data=>updateAmmo(data.ammo,data.reserve));
  state.socket.on('player:reloading',data=>{if(data.id===state.user?.id)toast(data.active?'Đang nạp đạn...':'Đã nạp đạn.');});
}
function refreshRooms(){if(state.socket?.connected)state.socket.emit('room:list');}
function renderRooms(rooms){const host=$('publicRooms');if(!host)return;if(!rooms.length){host.innerHTML='<div class="empty-card glass">Chưa có phòng công khai. Hãy tạo phòng và mời bạn bè vào chơi.</div>';return;}
  host.innerHTML=rooms.slice(0,9).map(r=>`<article class="room-tile"><b>${escapeHtml(r.name)}</b><small>${MAP_NAMES[r.map]||r.map} · ${r.count}/${r.maxPlayers} người · ${r.code}</small><button data-join-room="${r.id}">THAM GIA →</button></article>`).join('');
  host.querySelectorAll('[data-join-room]').forEach(btn=>btn.addEventListener('click',()=>state.socket.emit('room:join',{id:btn.dataset.joinRoom})));
}
function escapeHtml(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function showModal(html){$('modalContent').innerHTML=html;$('modalLayer').classList.remove('hidden');}
function closeModal(){$('modalLayer').classList.add('hidden');$('modalContent').replaceChildren();}
$('closeModal').addEventListener('click',closeModal);$('modalLayer').addEventListener('click',e=>{if(e.target===$('modalLayer'))closeModal();});
$('createRoomButton').addEventListener('click',()=>{
  showModal(`<div class="eyebrow">CREATE YOUR ROOM</div><h2>Tạo phòng mới</h2><label class="field">Tên phòng<input id="newRoomName" maxlength="32" placeholder="Cuộc săn cuối tuần"></label><label class="field">Bản đồ<select id="newRoomMap"><option value="forest">Rừng hoang dã</option><option value="village">Ngôi làng</option><option value="warehouse">Nhà kho</option><option value="ruins">Tàn tích cổ</option><option value="warzone">Chiến trường đổ nát</option><option value="base">Căn cứ quân sự</option></select></label><label class="field">Loại phòng<select id="newRoomPrivacy"><option value="public">Công khai</option><option value="private">Riêng tư (mã phòng)</option></select></label><button id="confirmCreateRoom" class="primary-btn wide">TẠO PHÒNG →</button>`);
  $('confirmCreateRoom').addEventListener('click',()=>{state.socket.emit('room:create',{name:$('newRoomName').value,map:$('newRoomMap').value,isPublic:$('newRoomPrivacy').value==='public',roleMode:'host-count',seekerCount:2,seconds:300});closeModal();});
});
$('joinRoomButton').addEventListener('click',()=>{showModal(`<div class="eyebrow">JOIN WITH CODE</div><h2>Tham gia phòng</h2><label class="field">Mã phòng<input id="roomCodeInput" maxlength="6" placeholder="A1B2C3" autocapitalize="characters"></label><button id="confirmJoinRoom" class="primary-btn wide">THAM GIA →</button>`);$('confirmJoinRoom').addEventListener('click',()=>{const code=$('roomCodeInput').value.trim().toUpperCase();if(code.length!==6)return toast('Mã phòng gồm 6 ký tự.');state.socket.emit('room:join',{code});closeModal();});});
$('playNowButton').addEventListener('click',()=>{
  if(!state.socket?.connected)return toast('Đang kết nối máy chủ...');
  state.socket.once('room:list',rooms=>{if(rooms?.length)state.socket.emit('room:join',{id:rooms[0].id});else state.socket.emit('room:create',{name:'Phòng chơi nhanh',map:'forest',isPublic:true,roleMode:'host-count',seekerCount:2,seconds:300});});state.socket.emit('room:list');
});
$('refreshRooms').addEventListener('click',refreshRooms);

function handleRoomUpdate(data){
  state.room=data.room;state.players=data.players||[];state.you=data.you||null;
  if($('roomScreen')&&!$('roomScreen').classList.contains('hidden'))renderRoom();
  if(state.game&&data.room.status==='playing'){
    state.game.setPlayers(state.players,data.you);
    const me=state.players.find(p=>String(p.id)===String(state.user?.id));if(me)state.game.setLocalState(me);
    updateHealth(data.you?.hp);updateAmmo(data.you?.ammo,data.you?.reserve);
  }
}
function renderRoom(){
  if(!state.room)return;const r=state.room;const isHost=String(state.user?.id)===String(r.hostId);
  $('roomTitle').textContent=r.name.toUpperCase();$('roomCode').textContent=r.code;$('playerCount').textContent=`${state.players.length}/${r.maxPlayers}`;
  $('mapSelect').value=r.map;$('roleMode').value=r.roleMode;$('seekerCount').value=r.seekerCount;$('manualSeekers').value=r.manualSeekers;$('manualHiders').value=r.manualHiders;$('timeSelect').value=String(r.seconds);
  $('mapSelect').disabled=!isHost;$('roleMode').disabled=!isHost;$('seekerCount').disabled=!isHost;$('manualSeekers').disabled=!isHost;$('manualHiders').disabled=!isHost;$('timeSelect').disabled=!isHost;
  $('seekerCountWrap').classList.toggle('hidden',r.roleMode!=='host-count');$('manualCounts').classList.toggle('hidden',r.roleMode!=='manual');
  const readyCount=state.players.filter(p=>p.ready).length;$('readySummary').textContent=`${readyCount}/${state.players.length} người đã sẵn sàng · cần ${r.minPlayers} người tối thiểu`;
  const you=state.you||{};$('readyButton').textContent=you.ready?'HỦY SẴN SÀNG':'SẴN SÀNG';$('readyButton').classList.toggle('active',you.ready);$('readyButton').disabled=r.status!=='waiting';
  $('startMatchButton').disabled=!isHost||r.status!=='waiting';$('startMatchButton').title=isHost?'Bắt đầu trận':'Chỉ chủ phòng mới có thể bắt đầu';$('hostHint').textContent=isHost?`Bạn là chủ phòng · cần ít nhất ${r.minPlayers} người thật`:'Chỉ chủ phòng mới có thể bắt đầu.';
  const slots=state.players.map(p=>`<div class="player-slot ${p.ready?'ready':''}"><div class="player-avatar">${escapeHtml((p.displayName||p.username||'?').slice(0,1).toUpperCase())}</div><b>${escapeHtml(p.displayName||p.username)}</b><small>${String(p.id)===String(r.hostId)?'CHỦ PHÒNG':p.ready?'ĐÃ SẴN SÀNG':'ĐANG CHỜ'}</small></div>`).join('');
  const empties=Math.max(0,Math.min(14,r.maxPlayers)-state.players.length);$('playerSlots').innerHTML=slots+Array.from({length:Math.min(empties,8)},()=>'<div class="player-slot empty-slot"><div class="player-avatar">＋</div><b>Đang chờ...</b><small>CHỖ TRỐNG</small></div>').join('');
}
$('readyButton').addEventListener('click',()=>state.socket.emit('room:ready',{ready:!state.you?.ready}));
$('startMatchButton').addEventListener('click',()=>state.socket.emit('room:start'));
$('leaveRoomButton').addEventListener('click',()=>{if(confirm('Rời phòng hiện tại?'))state.socket.emit('room:leave');});
$('copyCode').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(state.room?.code||'');toast('Đã sao chép mã phòng.');}catch{toast(`Mã phòng: ${state.room?.code||''}`);}});
let settingsTimer=null;['mapSelect','roleMode','seekerCount','manualSeekers','manualHiders','timeSelect'].forEach(id=>$(id).addEventListener('change',()=>{
  if(!state.room||String(state.user?.id)!==String(state.room.hostId))return;
  const data={map:$('mapSelect').value,roleMode:$('roleMode').value,seekerCount:Number($('seekerCount').value),manualSeekers:Number($('manualSeekers').value),manualHiders:Number($('manualHiders').value),seconds:Number($('timeSelect').value)};
  clearTimeout(settingsTimer);settingsTimer=setTimeout(()=>state.socket.emit('room:settings',data),120);
  $('seekerCountWrap').classList.toggle('hidden',data.roleMode!=='host-count');$('manualCounts').classList.toggle('hidden',data.roleMode!=='manual');
}));

function startMatch(data){
  showScreen('gameScreen');$('matchResult').classList.add('hidden');$('mapNameHud').textContent=MAP_NAMES[data.map]||data.map;$('matchTimer').textContent=formatTime(data.seconds);
  if(!state.game)state.game=new Game3D({mount:$('gameCanvasHost'),onCameraChange:first=>$('cameraModeButton').textContent=first?'1P':'3P'});
  state.game.setMap(data.map);state.game.setLocal(state.user.id,state.outfit);
  const me=(data.players||[]).find(p=>String(p.id)===String(state.user.id));if(me){state.game.setLocalState(me);setRole(data.role||me.role);}
  state.input={x:0,z:0,sprint:false,crouch:false,prone:false};state.game.setInput(state.input);startInputSync();
}
function setRole(role){const seeker=role==='seeker';$('roleName').textContent=seeker?'THỢ SĂN':'NGƯỜI TRỐN';$('roleName').style.color=seeker?'#ffb2a7':'#83e3d6';$('catchButton').style.display=seeker?'block':'none';}
function formatTime(value){const s=Math.max(0,Number(value)||0);return `${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;}
function updateHealth(hp){if(!Number.isFinite(Number(hp)))return;$('hpValue').textContent=`${hp} / 36`;$('hpBar').style.width=`${Math.max(0,hp)/36*100}%`;}
function updateAmmo(ammo,reserve){if(Number.isFinite(Number(ammo)))$('ammoValue').textContent=`${ammo} / ${reserve??40}`;}
function showMatchResult(data){stopInputSync();const won=(data.winner==='seekers'&&state.you?.role==='seeker')||(data.winner==='hiders'&&state.you?.role==='hider');$('resultTitle').textContent=data.winner==='seekers'?'THỢ SĂN CHIẾN THẮNG':'NGƯỜI TRỐN CHIẾN THẮNG';$('resultTitle').style.color=won?'#83e3d6':'#f1c987';$('resultText').textContent=won?'Bạn đã hoàn thành mục tiêu của vai trò mình.':'Trận đấu đã kết thúc. Hãy thử chiến thuật khác ở lượt tiếp theo.';$('matchResult').classList.remove('hidden');}
$('returnLobbyButton').addEventListener('click',()=>{disposeGame();$('matchResult').classList.add('hidden');showScreen('roomScreen');renderRoom();});
$('leaveGameButton').addEventListener('click',()=>{if(confirm('Rời trận và phòng chơi?'))state.socket.emit('room:leave');});
$('cameraModeButton').addEventListener('click',()=>{if(state.game)state.game.toggleCamera();});
function disposeGame(){stopInputSync();if(state.game){state.game.dispose();state.game=null;}}

function startInputSync(){stopInputSync();state.inputInterval=setInterval(()=>{
  if(!state.socket?.connected||!state.game||!state.room||state.room.status!=='playing')return;
  state.game.setInput(state.input);
  state.socket.emit('player:input',{x:state.input.x,z:state.input.z,sprint:state.input.sprint,crouch:state.input.crouch,prone:state.input.prone,jump:!!state.input.jump,
    yaw:state.game.yaw,pitch:state.game.pitch});
},50);}
function stopInputSync(){if(state.inputInterval)clearInterval(state.inputInterval);state.inputInterval=null;if(state.fireTimer)clearInterval(state.fireTimer);state.fireTimer=null;}
function shoot(){if(!state.game||!state.socket?.connected)return;state.socket.emit('player:shoot',{direction:state.game.aimDirection()});playTone(145,.055,'square',.025);}
function startFire(){if(state.fireTimer)return;shoot();state.fireTimer=setInterval(shoot,360);}
function stopFire(){if(state.fireTimer)clearInterval(state.fireTimer);state.fireTimer=null;}
function playTone(freq,duration,type='sine',volume=.02){try{const ctx=playTone.ctx||(playTone.ctx=new(window.AudioContext||window.webkitAudioContext)());const osc=ctx.createOscillator(),gain=ctx.createGain();osc.type=type;osc.frequency.value=freq;gain.gain.value=volume;gain.gain.exponentialRampToValueAtTime(.0001,ctx.currentTime+duration);osc.connect(gain);gain.connect(ctx.destination);osc.start();osc.stop(ctx.currentTime+duration);}catch{}}
$('reloadButton').addEventListener('click',()=>state.socket?.emit('player:reload'));
$('catchButton').addEventListener('click',()=>state.socket?.emit('player:catch'));
$('aimButton').addEventListener('click',()=>{state.aim=!state.aim;$('aimButton').classList.toggle('active',state.aim);$('crosshair').style.transform=state.aim?'translate(-50%,-50%) scale(1.45)':'translate(-50%,-50%)';});
$('fireButton').addEventListener('pointerdown',e=>{e.preventDefault();startFire();});$('fireButton').addEventListener('pointerup',stopFire);$('fireButton').addEventListener('pointerleave',stopFire);$('fireButton').addEventListener('pointercancel',stopFire);
$('jumpButton').addEventListener('pointerdown',e=>{e.preventDefault();state.jump=true;state.input.jump=true;playTone(260,.08);});$('jumpButton').addEventListener('pointerup',()=>{state.jump=false;state.input.jump=false;});
$('crouchButton').addEventListener('click',()=>{state.input.crouch=!state.input.crouch;if(state.input.crouch)state.input.prone=false;$('crouchButton').classList.toggle('active',state.input.crouch);$('proneButton').classList.remove('active');});
$('proneButton').addEventListener('click',()=>{state.input.prone=!state.input.prone;if(state.input.prone)state.input.crouch=false;$('proneButton').classList.toggle('active',state.input.prone);$('crouchButton').classList.remove('active');});
$('sprintButton').addEventListener('pointerdown',()=>{state.input.sprint=true;$('sprintButton').classList.add('active');});$('sprintButton').addEventListener('pointerup',()=>{state.input.sprint=false;$('sprintButton').classList.remove('active');});$('sprintButton').addEventListener('pointerleave',()=>{state.input.sprint=false;$('sprintButton').classList.remove('active');});

// Touch joystick controls movement; dragging the open world rotates the camera.
const zone=$('joystickZone'),knob=$('joystickKnob');let joyOrigin=null;
zone.addEventListener('pointerdown',e=>{e.preventDefault();zone.setPointerCapture(e.pointerId);state.joystickPointer=e.pointerId;const r=zone.getBoundingClientRect();joyOrigin={x:r.left+r.width/2,y:r.top+r.height/2};moveJoystick(e);});
zone.addEventListener('pointermove',e=>{if(e.pointerId===state.joystickPointer)moveJoystick(e);});
function moveJoystick(e){if(!joyOrigin)return;const dx=e.clientX-joyOrigin.x,dy=e.clientY-joyOrigin.y,len=Math.hypot(dx,dy),max=38,k=Math.min(1,max/(len||1));const x=dx*k,y=dy*k;knob.style.transform=`translate(${x}px,${y}px)`;state.input.x=x/max;state.input.z=y/max;}
function resetJoystick(){state.joystickPointer=null;joyOrigin=null;knob.style.transform='translate(0,0)';state.input.x=0;state.input.z=0;}
zone.addEventListener('pointerup',resetJoystick);zone.addEventListener('pointercancel',resetJoystick);zone.addEventListener('lostpointercapture',resetJoystick);
$('gameCanvasHost').addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'){if(e.button===2){state.aim=true;$('aimButton').classList.add('active');return;}if(e.button===0)startFire();state.cameraPointer={x:e.clientX,y:e.clientY};}});
$('gameCanvasHost').addEventListener('pointermove',e=>{if(!state.game)return;if(e.pointerType==='mouse'&&state.cameraPointer){const dx=e.clientX-state.cameraPointer.x,dy=e.clientY-state.cameraPointer.y;state.game.rotateCamera(dx,dy);state.cameraPointer={x:e.clientX,y:e.clientY};}});
$('gameCanvasHost').addEventListener('pointerup',e=>{if(e.pointerType==='mouse'){if(e.button===0)stopFire();if(e.button===2){state.aim=false;$('aimButton').classList.remove('active');}state.cameraPointer=null;}});$('gameCanvasHost').addEventListener('contextmenu',e=>e.preventDefault());
let lastTouch=null;$('gameCanvasHost').addEventListener('touchstart',e=>{if(!e.touches.length)return;const t=e.touches[0];lastTouch={x:t.clientX,y:t.clientY};},{passive:true});
$('gameCanvasHost').addEventListener('touchmove',e=>{if(!state.game||!lastTouch||!e.touches.length)return;const t=e.touches[0],dx=t.clientX-lastTouch.x,dy=t.clientY-lastTouch.y;state.game.rotateCamera(dx,dy);lastTouch={x:t.clientX,y:t.clientY};},{passive:true});
$('gameCanvasHost').addEventListener('touchend',()=>{lastTouch=null;},{passive:true});
window.addEventListener('keydown',e=>{if($('gameScreen').classList.contains('hidden'))return;state.keys.add(e.code);if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();updateKeyboard();if(e.code==='KeyR')state.socket?.emit('player:reload');if(e.code==='KeyC')state.input.crouch=!state.input.crouch;if(e.code==='KeyZ')state.input.prone=!state.input.prone;});
window.addEventListener('keyup',e=>{state.keys.delete(e.code);updateKeyboard();if(e.code==='Space')state.input.jump=false;});
function updateKeyboard(){const k=state.keys;const x=(k.has('KeyD')||k.has('ArrowRight')?1:0)-(k.has('KeyA')||k.has('ArrowLeft')?1:0);const z=(k.has('KeyS')||k.has('ArrowDown')?1:0)-(k.has('KeyW')||k.has('ArrowUp')?1:0);if(!state.joystickPointer){state.input.x=x;state.input.z=z;}state.input.sprint=k.has('ShiftLeft')||k.has('ShiftRight');state.input.jump=k.has('Space');}
window.addEventListener('blur',()=>{state.keys.clear();stopFire();resetJoystick();state.input.sprint=false;});

// Lobby profile and utility panels.
document.querySelectorAll('.nav-item[data-panel]').forEach(btn=>btn.addEventListener('click',()=>openPanel(btn.dataset.panel)));
$('profileButton').addEventListener('click',()=>openPanel('profile'));$('closePanel').addEventListener('click',()=>$('panelOverlay').classList.add('hidden'));
function openPanel(type){const panel=$('panelContent');$('panelOverlay').classList.remove('hidden');document.querySelectorAll('.nav-item[data-panel]').forEach(b=>b.classList.toggle('active',b.dataset.panel===type));
  if(type==='profile'){
    const u=state.user;panel.innerHTML=`<div class="eyebrow">PLAYER PROFILE</div><h2>${escapeHtml(u.displayName)}</h2><p class="muted">@${escapeHtml(u.username)}</p><div class="profile-stats"><div class="stat-chip"><b>${u.wins}</b><small>CHIẾN THẮNG</small></div><div class="stat-chip"><b>${u.xp}</b><small>KINH NGHIỆM</small></div><div class="stat-chip"><b>${u.matches}</b><small>TRẬN ĐẤU</small></div></div><p class="muted">Coins: ✦ ${u.coins} · Bắt được: ${u.catches}</p>`;
  }else if(type==='wardrobe'){
    panel.innerHTML=`<div class="eyebrow">CHARACTER CUSTOMIZATION</div><h2>Tủ đồ</h2><p class="muted">Chọn màu cơ bản cho bộ trang phục của nhân vật.</p><label class="field">Áo / thân<input id="outfitBody" type="color" value="${state.outfit.body}"></label><label class="field">Phụ kiện<input id="outfitAccent" type="color" value="${state.outfit.accent}"></label><label class="field">Tóc<input id="outfitHair" type="color" value="${state.outfit.hair}"></label><button id="saveOutfit" class="primary-btn wide">LƯU TRANG PHỤC</button>`;
    $('saveOutfit').addEventListener('click',async()=>{try{const outfit={body:$('outfitBody').value,accent:$('outfitAccent').value,hair:$('outfitHair').value};const data=await api('/api/profile/outfit',{method:'PUT',body:JSON.stringify({outfit})});state.user=data.user;state.outfit=outfit;if(state.game)state.game.setOutfit(outfit);toast('Đã lưu trang phục.');}catch(err){toast(err.message);}});
  }else if(type==='missions'){
    panel.innerHTML='<div class="eyebrow">DAILY OBJECTIVES</div><h2>Nhiệm vụ</h2><p class="muted">Hoàn thành mục tiêu để nhận thêm kinh nghiệm và xu.</p><div id="missionList">Đang tải...</div>';
    api('/api/missions').then(data=>{$('missionList').innerHTML=data.missions.map(m=>`<div class="mission-row"><b>${escapeHtml(m.title)} · +${m.reward} xu</b><small>${escapeHtml(m.description)} (${m.progress}/${m.goal})</small><div class="progress"><i style="width:${m.progress/m.goal*100}%"></i></div></div>`).join('');}).catch(err=>toast(err.message));
  }else if(type==='leaderboard'){
    panel.innerHTML='<div class="eyebrow">TOP PLAYERS</div><h2>Xếp hạng</h2><div id="leaderList">Đang tải...</div>';
    api('/api/leaderboard').then(data=>{$('leaderList').innerHTML=data.players.length?data.players.map(p=>`<div class="leader-row">#${p.rank} <b>${escapeHtml(p.displayName)}</b><span style="float:right;color:var(--aqua)">${p.wins} thắng</span></div>`).join(''):'Chưa có dữ liệu.';}).catch(err=>toast(err.message));
  }else if(type==='settings'){
    panel.innerHTML='<div class="eyebrow">GAME OPTIONS</div><h2>Cài đặt</h2><p class="muted">Game tự giảm độ nặng đồ họa trên trình duyệt điện thoại. Dùng nút 3P/1P trong trận để đổi góc nhìn.</p><label class="field">Độ nhạy camera<input id="sensitivity" type="range" min="1" max="10" value="5"></label><button id="logoutFromSettings" class="primary-btn wide">ĐĂNG XUẤT</button>';
    $('logoutFromSettings').addEventListener('click',logout);
  }else{
    panel.innerHTML='<div class="eyebrow">BLOCK HUNT 3D</div><h2>Sảnh chính</h2><p class="muted">Tạo phòng, tham gia bạn bè hoặc vào một phòng công khai.</p>';
  }
}
$('logoutButton').addEventListener('click',logout);
function logout(){if(state.socket)state.socket.disconnect();disposeGame();state.token='';state.user=null;localStorage.removeItem('bh3d_token');showScreen('authScreen');setAuthMode('login');$('password').value='';$('panelOverlay').classList.add('hidden');}

// Restore a previous session after the page refreshes.
(async()=>{
  setAuthMode('login');
  if(!state.token){showScreen('authScreen');return;}
  try{await loadMe();await enterLobby();}catch{state.token='';localStorage.removeItem('bh3d_token');showScreen('authScreen');}
})();

if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
