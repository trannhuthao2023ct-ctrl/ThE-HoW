'use strict';

const crypto = require('crypto');
const db = require('./database');
const { PLAYER_MAX_HP, damageForRole, validManualRoleCounts } = require('./rules');

const MAPS = new Set(['forest', 'village', 'warehouse', 'ruins', 'warzone', 'base']);
const ROLE_MODES = new Set(['host-count', 'random-count', 'manual']);
const MAX_PLAYERS = Math.max(7, Math.min(14, Number(process.env.MAX_PLAYERS) || 14));
const MIN_PLAYERS = Math.max(2, Math.min(MAX_PLAYERS, Number(process.env.MIN_PLAYERS) || 7));
const DEFAULT_SECONDS = Math.max(60, Math.min(900, Number(process.env.MATCH_SECONDS) || 300));
const WORLD_LIMIT = 48;

const MAP_OBSTACLES = {
  forest: [{x:9,z:8,r:2.0},{x:-12,z:-7,r:2.5},{x:2,z:-16,r:2.0},{x:-18,z:14,r:2.4}],
  village: [{x:10,z:8,r:4.8},{x:-12,z:-8,r:4.8},{x:16,z:-16,r:3.8},{x:-18,z:16,r:4.2}],
  warehouse: [{x:8,z:8,r:3.5},{x:-9,z:9,r:3.5},{x:10,z:-11,r:3.5},{x:-13,z:-12,r:3.5}],
  ruins: [{x:8,z:8,r:2.3},{x:-10,z:10,r:2.3},{x:12,z:-13,r:2.3},{x:-14,z:-12,r:2.3}],
  warzone: [{x:8,z:8,r:3.0},{x:-12,z:9,r:3.0},{x:13,z:-12,r:3.0},{x:-16,z:-14,r:3.0}],
  base: [{x:10,z:8,r:4.0},{x:-12,z:8,r:4.0},{x:10,z:-14,r:4.0},{x:-14,z:-14,r:4.0}]
};

function cleanName(value, max = 24) { return String(value || '').trim().replace(/[<>\u0000-\u001f]/g, '').slice(0, max); }
function code() { return crypto.randomBytes(3).toString('hex').toUpperCase(); }
function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }
function randomSpawn(index, role) {
  const angle = (index * 2.399963229728653) + (role === 'seeker' ? Math.PI : 0);
  const radius = role === 'seeker' ? 8 + (index % 3) : 17 + (index % 5) * 2;
  return { x: Math.cos(angle) * radius, y: 0, z: Math.sin(angle) * radius };
}
function distance(a,b) { return Math.hypot(a.x-b.x, a.y-b.y, a.z-b.z); }
function normalize(v) {
  const len = Math.hypot(Number(v?.x)||0, Number(v?.y)||0, Number(v?.z)||0) || 1;
  return { x:(Number(v?.x)||0)/len, y:(Number(v?.y)||0)/len, z:(Number(v?.z)||0)/len };
}
function raySphere(origin, dir, center, radius) {
  const ox=origin.x-center.x, oy=origin.y-center.y, oz=origin.z-center.z;
  const b=ox*dir.x+oy*dir.y+oz*dir.z;
  const c=ox*ox+oy*oy+oz*oz-radius*radius;
  const h=b*b-c;
  if (h<0) return null;
  const t=-b-Math.sqrt(h);
  return t>=0 ? t : null;
}

function positionBlocked(map, x, z, padding = 0.65) {
  return (MAP_OBSTACLES[map] || []).some(o => Math.hypot(x - o.x, z - o.z) < o.r + padding);
}

function blocked(map, origin, direction, maxDistance) {
  // Conservative circular cover checks. The client maps use matching major cover locations.
  for (const o of MAP_OBSTACLES[map] || []) {
    const ox=o.x-origin.x, oz=o.z-origin.z;
    const t=ox*direction.x+oz*direction.z;
    if (t<=0 || t>=maxDistance) continue;
    const px=origin.x+direction.x*t, pz=origin.z+direction.z*t;
    if (Math.hypot(px-o.x,pz-o.z)<o.r) return true;
  }
  return false;
}

class GameManager {
  constructor(io) {
    this.io = io;
    this.rooms = new Map();
    this.socketRooms = new Map();
    this.socketUsers = new Map();
    this.syncTimer = setInterval(() => this.tick(), 50);
  }

  attach(socket, user) {
    this.socketUsers.set(socket.id, user);
    socket.data.userId = user.id;
    socket.on('room:list', () => socket.emit('room:list', this.publicRooms()));
    socket.on('room:create', data => this.createRoom(socket, data || {}));
    socket.on('room:join', data => this.joinRoom(socket, data || {}));
    socket.on('room:leave', () => this.leaveRoom(socket, 'left'));
    socket.on('room:ready', data => this.setReady(socket, !!data?.ready));
    socket.on('room:settings', data => this.updateSettings(socket, data || {}));
    socket.on('room:start', () => this.startMatch(socket));
    socket.on('player:input', data => this.playerInput(socket, data || {}));
    socket.on('player:shoot', data => this.shoot(socket, data || {}));
    socket.on('player:reload', () => this.reload(socket));
    socket.on('player:catch', () => this.catchNearby(socket));
    socket.on('disconnect', () => {
      this.leaveRoom(socket, 'disconnect');
      this.socketUsers.delete(socket.id);
    });
  }

  current(socket) {
    const roomId = this.socketRooms.get(socket.id);
    const room = roomId ? this.rooms.get(roomId) : null;
    const player = room ? [...room.players.values()].find(p => p.socketId === socket.id) : null;
    return { room, player };
  }

  publicRooms() {
    return [...this.rooms.values()].filter(r => r.isPublic && r.status === 'waiting' && r.players.size < r.maxPlayers).map(r => ({
      id:r.id, code:r.code, name:r.name, map:r.map, count:r.players.size, maxPlayers:r.maxPlayers,
      host:r.hostName, roleMode:r.roleMode
    }));
  }

  createRoom(socket, data) {
    const user = this.socketUsers.get(socket.id);
    if (!user) return this.error(socket, 'Hãy đăng nhập lại.');
    if (this.socketRooms.has(socket.id)) return this.error(socket, 'Rời phòng hiện tại trước.');
    const map = MAPS.has(data.map) ? data.map : 'forest';
    const roleMode = ROLE_MODES.has(data.roleMode) ? data.roleMode : 'host-count';
    const id = crypto.randomUUID();
    let roomCode = code(); while ([...this.rooms.values()].some(r => r.code === roomCode)) roomCode = code();
    const room = {
      id, code:roomCode, name:cleanName(data.name,32) || `${user.displayName} · Phòng săn tìm`,
      hostId:user.id, hostName:user.displayName, isPublic:data.isPublic !== false,
      maxPlayers:MAX_PLAYERS, map, roleMode, seekerCount:Math.max(1, Number(data.seekerCount)||2),
      manualSeekers:Math.max(1, Number(data.manualSeekers)||2), manualHiders:Math.max(1, Number(data.manualHiders)||5),
      seconds:clamp(Number(data.seconds)||DEFAULT_SECONDS,60,900), status:'waiting', players:new Map(),
      timer:null, timeLeft:0, createdAt:Date.now(), result:null
    };
    this.rooms.set(id, room);
    this.addPlayer(room, socket, user);
    socket.emit('room:created', { code:room.code });
    this.broadcastRoom(room);
    this.broadcastRoomList();
  }

  joinRoom(socket, data) {
    const user = this.socketUsers.get(socket.id);
    if (!user) return this.error(socket, 'Hãy đăng nhập lại.');
    if (this.socketRooms.has(socket.id)) return this.error(socket, 'Rời phòng hiện tại trước.');
    let room = data.id ? this.rooms.get(String(data.id)) : null;
    if (!room && data.code) room = [...this.rooms.values()].find(r => r.code === String(data.code).trim().toUpperCase());
    if (!room) return this.error(socket, 'Không tìm thấy phòng.');
    if (room.status !== 'waiting') return this.error(socket, 'Trận đấu đã bắt đầu.');
    if (room.players.size >= room.maxPlayers) return this.error(socket, 'Phòng đã đủ người.');
    if ([...room.players.values()].some(p => p.id === user.id)) return this.error(socket, 'Tài khoản đã ở trong phòng.');
    this.addPlayer(room, socket, user);
    this.broadcastRoom(room); this.broadcastRoomList();
  }

  addPlayer(room, socket, user) {
    const player = {
      id:user.id, socketId:socket.id, username:user.username, displayName:user.displayName,
      ready:false, role:null, outfit:user.outfit||{body:'#537baf',accent:'#d8b36b',hair:'#292b35'}, hp:PLAYER_MAX_HP, maxHp:PLAYER_MAX_HP, alive:true, ammo:8, magazine:8, reserve:40,
      reloading:false, position:{x:0,y:0,z:0}, vy:0, lastJumpAt:0, jumpHeld:false, yaw:0, pitch:0, crouch:false, prone:false,
      sprint:false, moving:false, lastInputAt:Date.now(), lastShotAt:0, reloadTimer:null
    };
    room.players.set(user.id, player);
    this.socketRooms.set(socket.id, room.id);
    socket.join(room.id);
    socket.emit('room:joined', { roomId:room.id, code:room.code });
  }

  setReady(socket, ready) {
    const {room,player}=this.current(socket); if (!room || !player || room.status!=='waiting') return;
    player.ready=ready; this.broadcastRoom(room);
  }

  updateSettings(socket, data) {
    const {room,player}=this.current(socket); if (!room || !player || player.id!==room.hostId || room.status!=='waiting') return;
    if (MAPS.has(data.map)) room.map=data.map;
    if (ROLE_MODES.has(data.roleMode)) room.roleMode=data.roleMode;
    if (Number.isFinite(Number(data.seekerCount))) room.seekerCount=clamp(Math.floor(Number(data.seekerCount)),1,room.maxPlayers-1);
    if (Number.isFinite(Number(data.manualSeekers))) room.manualSeekers=Math.floor(Number(data.manualSeekers));
    if (Number.isFinite(Number(data.manualHiders))) room.manualHiders=Math.floor(Number(data.manualHiders));
    if (Number.isFinite(Number(data.seconds))) room.seconds=clamp(Math.floor(Number(data.seconds)),60,900);
    if (typeof data.isPublic==='boolean') room.isPublic=data.isPublic;
    this.broadcastRoom(room); this.broadcastRoomList();
  }

  startMatch(socket) {
    const {room,player}=this.current(socket);
    if (!room || !player || player.id!==room.hostId) return this.error(socket,'Chỉ chủ phòng mới được bắt đầu.');
    if (room.status!=='waiting') return this.error(socket,'Phòng không ở trạng thái chờ.');
    const players=[...room.players.values()];
    if (players.length<MIN_PLAYERS) return this.error(socket,`Cần ít nhất ${MIN_PLAYERS} người thật để bắt đầu.`);
    if (players.length>room.maxPlayers) return this.error(socket,'Phòng vượt quá số người cho phép.');
    if (players.some(p=>!p.ready)) return this.error(socket,'Tất cả người chơi phải sẵn sàng.');
    let seekers=room.seekerCount;
    if (room.roleMode==='random-count') seekers=1+Math.floor(Math.random()*(players.length-1));
    if (room.roleMode==='manual') {
      if (!validManualRoleCounts(players.length, room.manualSeekers, room.manualHiders)) {
        return this.error(socket,`Số thợ săn + người trốn phải bằng ${players.length}.`);
      }
      seekers=room.manualSeekers;
    }
    seekers=clamp(Math.floor(seekers),1,players.length-1);
    const shuffled=[...players].sort(()=>Math.random()-.5);
    const seekerIds=new Set(shuffled.slice(0,seekers).map(p=>p.id));
    players.forEach((p,i)=>{
      p.role=seekerIds.has(p.id)?'seeker':'hider'; p.hp=PLAYER_MAX_HP; p.alive=true; p.ammo=8; p.reserve=40;
      p.reloading=false; p.crouch=false; p.prone=false; p.position=randomSpawn(i,p.role); p.ready=false;
    });
    room.status='playing'; room.timeLeft=room.seconds; room.result=null;
    for (const p of players) this.io.to(p.socketId).emit('match:start', { map:room.map, seconds:room.seconds, role:p.role, players:players.map(q=>({id:q.id,position:q.position})) });
    this.broadcastRoom(room);
    room.timer=setInterval(()=>{
      if (!this.rooms.has(room.id) || room.status!=='playing') return;
      room.timeLeft=Math.max(0,room.timeLeft-1);
      const currentPlayers=[...room.players.values()];
      const aliveHiders=currentPlayers.filter(p=>p.role==='hider'&&p.alive).length;
      const aliveSeekers=currentPlayers.filter(p=>p.role==='seeker'&&p.alive).length;
      if (aliveHiders===0) return this.finishMatch(room,'seekers');
      if (aliveSeekers===0) return this.finishMatch(room,'hiders');
      if (room.timeLeft<=0) return this.finishMatch(room,'hiders');
      this.io.to(room.id).emit('match:clock',{timeLeft:room.timeLeft,aliveHiders});
    },1000);
    this.broadcastRoomList();
  }

  playerInput(socket, data) {
    const {room,player}=this.current(socket); if (!room || !player || room.status!=='playing' || !player.alive) return;
    const now=Date.now(); const dt=clamp((now-player.lastInputAt)/1000,0,0.09); player.lastInputAt=now;
    const yaw=Number(data.yaw); if (Number.isFinite(yaw)) player.yaw=yaw;
    const pitch=Number(data.pitch); if (Number.isFinite(pitch)) player.pitch=clamp(pitch,-1.15,1.15);
    const ix=clamp(Number(data.x)||0,-1,1), iz=clamp(Number(data.z)||0,-1,1);
    let len=Math.hypot(ix,iz); const nx=len>1?ix/len:ix, nz=len>1?iz/len:iz;
    player.sprint=!!data.sprint && !data.crouch && !data.prone;
    player.crouch=!!data.crouch; player.prone=!!data.prone;
    const speed=player.prone?1.15:player.crouch?2.15:player.sprint?7.2:4.6;
    const forward={x:-Math.sin(player.yaw),z:-Math.cos(player.yaw)};
    const right={x:Math.cos(player.yaw),z:-Math.sin(player.yaw)};
    const vx=(right.x*nx+forward.x*(-nz))*speed*dt;
    const vz=(right.z*nx+forward.z*(-nz))*speed*dt;
    const nextX=clamp(player.position.x+vx,-WORLD_LIMIT,WORLD_LIMIT);
    const nextZ=clamp(player.position.z+vz,-WORLD_LIMIT,WORLD_LIMIT);
    if(!positionBlocked(room.map,nextX,player.position.z)) player.position.x=nextX;
    if(!positionBlocked(room.map,player.position.x,nextZ)) player.position.z=nextZ;
    if(data.jump && !player.jumpHeld && now-player.lastJumpAt>650 && player.position.y<=0.02){player.vy=5.2;player.lastJumpAt=now;}
    player.jumpHeld=!!data.jump;
    if(player.position.y>0 || player.vy>0){player.vy-=13.5*dt;player.position.y+=player.vy*dt;if(player.position.y<=0){player.position.y=0;player.vy=0;}}
    player.moving=Math.hypot(ix,iz)>.05;
  }

  shoot(socket, data) {
    const {room,player}=this.current(socket); if (!room || !player || room.status!=='playing' || !player.alive) return;
    const now=Date.now();
    if (player.reloading || player.ammo<=0 || now-player.lastShotAt<330) return;
    player.lastShotAt=now; player.ammo--;
    const dir=normalize(data.direction || {x:-Math.sin(player.yaw),y:0,z:-Math.cos(player.yaw)});
    const facing={x:-Math.sin(player.yaw),z:-Math.cos(player.yaw)};
    const aimLength=Math.hypot(dir.x,dir.z)||1;
    const facingDot=(dir.x*facing.x+dir.z*facing.z)/aimLength;
    if(facingDot<0.35){player.ammo++;return;}
    const origin={x:player.position.x,y:player.prone ? 0.65 : player.crouch ? 1.0 : 1.35,z:player.position.z};
    const maxDistance=32; let hit=null; let nearest=maxDistance;
    for (const target of room.players.values()) {
      if (target.id===player.id || !target.alive) continue;
      const center={x:target.position.x,y:target.position.y+(target.prone ? 0.55 : target.crouch ? 0.95 : 1.25),z:target.position.z};
      const t=raySphere(origin,dir,center,0.62);
      if (t!==null && t<nearest && !blocked(room.map,origin,dir,t)) { nearest=t; hit=target; }
    }
    if (hit) {
      const damage=damageForRole(player.role);
      hit.hp=Math.max(0,hit.hp-damage);
      if (hit.hp===0) { hit.alive=false; hit.reloading=false; if(hit.reloadTimer) clearTimeout(hit.reloadTimer); }
      this.io.to(room.id).emit('combat:hit',{by:player.id,target:hit.id,damage,hp:hit.hp,eliminated:!hit.alive,role:player.role});
      if (!hit.alive && hit.role==='hider') db.getPublicUser(player.id).then(u=>u&&db.updateUser(player.id,{catches:u.catches+1})).catch(()=>{});
    } else {
      this.io.to(room.id).emit('combat:miss',{by:player.id});
    }
    socket.emit('player:ammo',{ammo:player.ammo,reserve:player.reserve});
    if (room.players.size) this.checkWinner(room);
  }

  reload(socket) {
    const {room,player}=this.current(socket); if(!room||!player||room.status!=='playing'||!player.alive||player.reloading||player.ammo>=player.magazine||player.reserve<=0)return;
    player.reloading=true; this.io.to(room.id).emit('player:reloading',{id:player.id,active:true});
    player.reloadTimer=setTimeout(()=>{
      const need=player.magazine-player.ammo, take=Math.min(need,player.reserve);
      player.ammo+=take; player.reserve-=take; player.reloading=false; player.reloadTimer=null;
      this.io.to(room.id).emit('player:reloading',{id:player.id,active:false});
      this.io.to(player.socketId).emit('player:ammo',{ammo:player.ammo,reserve:player.reserve});
    },1450);
  }

  catchNearby(socket) {
    const {room,player}=this.current(socket); if(!room||!player||room.status!=='playing'||!player.alive||player.role!=='seeker')return;
    let target=null, best=2.15;
    for(const p of room.players.values()) if(p.role==='hider'&&p.alive){const d=distance(player.position,p.position);if(d<best){best=d;target=p;}}
    if(!target) return this.error(socket,'Chưa có người trốn ở đủ gần.');
    target.hp=0; target.alive=false;
    db.getPublicUser(player.id).then(u=>u&&db.updateUser(player.id,{catches:u.catches+1})).catch(()=>{});
    this.io.to(room.id).emit('combat:caught',{by:player.id,target:target.id});
    this.checkWinner(room);
  }

  checkWinner(room) {
    const players=[...room.players.values()];
    const aliveHiders=players.filter(p=>p.role==='hider'&&p.alive).length;
    const aliveSeekers=players.filter(p=>p.role==='seeker'&&p.alive).length;
    if(aliveHiders===0) this.finishMatch(room,'seekers');
    else if(aliveSeekers===0) this.finishMatch(room,'hiders');
  }

  async finishMatch(room, winner) {
    if(room.status!=='playing') return;
    room.status='results'; room.result=winner;
    if(room.timer) clearInterval(room.timer); room.timer=null;
    const players=[...room.players.values()];
    const tasks=players.map(async p=>{
      const won=(winner==='seekers'&&p.role==='seeker')||(winner==='hiders'&&p.role==='hider');
      const old=await db.getPublicUser(p.id);
      if(old) await db.updateUser(p.id,{matches:old.matches+1,wins:old.wins+(won?1:0),losses:old.losses+(won?0:1),xp:old.xp+(won?120:50),coins:old.coins+(won?100:30)});
    });
    for(const p of players){if(p.reloadTimer)clearTimeout(p.reloadTimer);p.reloadTimer=null;p.reloading=false;}
    await Promise.allSettled(tasks);
    this.io.to(room.id).emit('match:ended',{winner,players:players.map(p=>({id:p.id,role:p.role,alive:p.alive,hp:p.hp}))});
    this.broadcastRoom(room);
    setTimeout(()=>{
      const still=this.rooms.get(room.id); if(!still)return;
      // Return the same room to the waiting lobby; users remain connected.
      still.status='waiting'; still.result=null;
      for(const p of still.players.values()) {p.role=null;p.hp=PLAYER_MAX_HP;p.alive=true;p.ready=false;p.ammo=8;p.reserve=40;p.reloading=false;p.vy=0;p.jumpHeld=false;p.crouch=false;p.prone=false;p.position={x:0,y:0,z:0};}
      this.broadcastRoom(still); this.broadcastRoomList();
    },12000);
  }

  leaveRoom(socket, reason='left') {
    const {room,player}=this.current(socket); if(!room||!player){this.socketRooms.delete(socket.id);return;}
    if(player.reloadTimer)clearTimeout(player.reloadTimer);
    room.players.delete(player.id); socket.leave(room.id); this.socketRooms.delete(socket.id);
    socket.emit('room:left',{reason});
    if(room.players.size===0){if(room.timer)clearInterval(room.timer);this.rooms.delete(room.id);}
    else {
      if(room.hostId===player.id){const next=room.players.values().next().value;room.hostId=next.id;room.hostName=next.displayName;}
      if(room.status==='playing') this.checkWinner(room);
      this.broadcastRoom(room);
    }
    this.broadcastRoomList();
  }

  tick() {
    for(const room of this.rooms.values()) if(room.status==='playing') this.broadcastRoom(room);
  }

  broadcastRoom(room) {
    const all=[...room.players.values()];
    for(const p of all){
      const publicPlayers=all.map(q=>({id:q.id,username:q.username,displayName:q.displayName,outfit:q.outfit,ready:q.ready,
        role:(room.status==='results'?q.role:null),alive:q.alive,hp:q.hp,position:q.position,yaw:q.yaw,
        crouch:q.crouch,prone:q.prone,sprint:q.sprint,moving:q.moving,ammo:q.ammo,reloading:q.reloading}));
      this.io.to(p.socketId).emit('room:update',{
        room:{id:room.id,code:room.code,name:room.name,hostId:room.hostId,hostName:room.hostName,
          map:room.map,roleMode:room.roleMode,seekerCount:room.seekerCount,manualSeekers:room.manualSeekers,
          manualHiders:room.manualHiders,seconds:room.seconds,isPublic:room.isPublic,status:room.status,
          timeLeft:room.timeLeft,result:room.result,minPlayers:MIN_PLAYERS,maxPlayers:room.maxPlayers},
        players:publicPlayers,you:{id:p.id,ready:p.ready,role:p.role,hp:p.hp,maxHp:p.maxHp,alive:p.alive,
          ammo:p.ammo,reserve:p.reserve,reloading:p.reloading,position:p.position,yaw:p.yaw,crouch:p.crouch,prone:p.prone,moving:p.moving}
      });
    }
  }

  broadcastRoomList(){this.io.emit('room:list',this.publicRooms());}
  error(socket,message){socket.emit('app:error',{message});}
}

module.exports = { GameManager, MIN_PLAYERS, MAX_PLAYERS };
