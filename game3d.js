import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.js';

const MAP_LABELS = {forest:'RỪNG HOANG DÃ',village:'NGÔI LÀNG',warehouse:'NHÀ KHO',ruins:'TÀN TÍCH CỔ',warzone:'CHIẾN TRƯỜNG ĐỔ NÁT',base:'CĂN CỨ QUÂN SỰ'};
const PALETTES = [0x5e8178,0x9a735a,0x56738f,0x8b6576,0x9a9a74,0x527b6d,0x8b785b,0x63728c];
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

function mat(color, roughness=0.9) { return new THREE.MeshStandardMaterial({color,roughness,metalness:0.02}); }
function box(group,x,y,z,w,h,d,color,rotation=0) {
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat(color));
  mesh.position.set(x,y+h/2,z); mesh.rotation.y=rotation; mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);return mesh;
}
function seeded(seed){let t=seed>>>0;return()=>{t+=0x6D2B79F5;let x=t;x=Math.imul(x^(x>>>15),x|1);x^=x+Math.imul(x^(x>>>7),x|61);return((x^(x>>>14))>>>0)/4294967296;};}

function makeAvatar(id, outfit={}) {
  const root=new THREE.Group();
  const seed=[...String(id)].reduce((a,c)=>a+c.charCodeAt(0),0);
  const random=seeded(seed);
  const bodyColor=outfit.body||PALETTES[Math.floor(random()*PALETTES.length)];
  const accentColor=outfit.accent||0xc0a06e;
  const hairColor=outfit.hair||0x282b31;
  const bodyMat=mat(bodyColor), accentMat=mat(accentColor), skinMat=mat(0xc99e7d), hairMat=mat(hairColor), darkMat=mat(0x26313a);
  const torso=new THREE.Mesh(new THREE.CapsuleGeometry(.31,.48,4,7),bodyMat);torso.position.y=1.15;torso.castShadow=true;root.add(torso);
  const head=new THREE.Mesh(new THREE.SphereGeometry(.225,12,10),skinMat);head.position.y=1.79;head.castShadow=true;root.add(head);
  const hair=new THREE.Mesh(new THREE.SphereGeometry(.235,12,8,0,Math.PI*2,0,Math.PI*.53),hairMat);hair.position.y=1.85;root.add(hair);
  const face=new THREE.Mesh(new THREE.BoxGeometry(.105,.035,.018),darkMat);face.position.set(0,1.79,.213);root.add(face);
  const neck=new THREE.Mesh(new THREE.CylinderGeometry(.09,.1,.13,8),skinMat);neck.position.y=1.55;root.add(neck);
  const backpack=new THREE.Mesh(new THREE.BoxGeometry(.34,.45,.16),accentMat);backpack.position.set(0,1.2,-.31);root.add(backpack);
  const arms=[],legs=[];
  for(const side of [-1,1]){
    const armPivot=new THREE.Group();armPivot.position.set(side*.39,1.39,0);root.add(armPivot);
    const upper=new THREE.Mesh(new THREE.CapsuleGeometry(.095,.35,3,6),bodyMat);upper.position.y=-.22;armPivot.add(upper);
    const hand=new THREE.Mesh(new THREE.SphereGeometry(.09,8,6),skinMat);hand.position.set(0,-.48,.02);armPivot.add(hand);arms.push(armPivot);
    const legPivot=new THREE.Group();legPivot.position.set(side*.17,.79,0);root.add(legPivot);
    const leg=new THREE.Mesh(new THREE.CapsuleGeometry(.115,.48,3,6),darkMat);leg.position.y=-.27;legPivot.add(leg);
    const boot=new THREE.Mesh(new THREE.BoxGeometry(.21,.14,.34),accentMat);boot.position.set(0,-.53,.08);legPivot.add(boot);legs.push(legPivot);
  }
  const belt=new THREE.Mesh(new THREE.BoxGeometry(.58,.12,.35),accentMat);belt.position.y=.91;root.add(belt);
  const weapon=new THREE.Group();const gunBody=new THREE.Mesh(new THREE.BoxGeometry(.48,.13,.16),darkMat);weapon.add(gunBody);const barrel=new THREE.Mesh(new THREE.CylinderGeometry(.035,.035,.34,7),darkMat);barrel.rotation.x=Math.PI/2;barrel.position.z=.22;weapon.add(barrel);const grip=new THREE.Mesh(new THREE.BoxGeometry(.09,.2,.1),accentMat);grip.position.set(-.11,-.13,.01);weapon.add(grip);weapon.position.set(.24,1.23,.28);root.add(weapon);
  root.userData={arms,legs,torso,head,bodyMat,baseY:0};
  root.scale.setScalar(1);
  return root;
}

export class Game3D {
  constructor({mount,onCameraChange=()=>{}}={}){
    this.mount=mount;this.onCameraChange=onCameraChange;this.map='forest';this.avatars=new Map();this.localId=null;
    this.localPosition=new THREE.Vector3(0,0,0);this.yaw=0;this.pitch=-.12;this.firstPerson=false;this.input={x:0,z:0,sprint:false,crouch:false,prone:false,jump:false};this.jumpVelocity=0;this.grounded=true;this.jumpWasDown=false;
    this.clock=new THREE.Clock();this.lastSend=0;this.running=true;
    this.renderer=new THREE.WebGLRenderer({antialias:false,alpha:false,powerPreference:'high-performance'});
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));this.renderer.setSize(mount.clientWidth||window.innerWidth,mount.clientHeight||window.innerHeight);
    this.renderer.outputColorSpace=THREE.SRGBColorSpace;this.renderer.toneMapping=THREE.ACESFilmicToneMapping;this.renderer.toneMappingExposure=1.05;
    const lowPowerDevice=window.matchMedia?.('(pointer: coarse)').matches||window.innerWidth<850;this.renderer.shadowMap.enabled=!lowPowerDevice;this.renderer.shadowMap.type=THREE.PCFSoftShadowMap;mount.replaceChildren(this.renderer.domElement);
    this.scene=new THREE.Scene();this.scene.background=new THREE.Color(0x9eb5ae);this.scene.fog=new THREE.Fog(0x9eb5ae,45,118);
    this.camera=new THREE.PerspectiveCamera(67,mount.clientWidth/mount.clientHeight,.1,180);
    const hemi=new THREE.HemisphereLight(0xe3f1e9,0x384d42,2.0);this.scene.add(hemi);
    this.sun=new THREE.DirectionalLight(0xffe6c2,2.25);this.sun.position.set(-28,45,23);this.sun.castShadow=!lowPowerDevice;this.sun.shadow.mapSize.set(1024,1024);this.sun.shadow.camera.left=-55;this.sun.shadow.camera.right=55;this.sun.shadow.camera.top=55;this.sun.shadow.camera.bottom=-55;this.scene.add(this.sun);
    this.worldGroup=new THREE.Group();this.scene.add(this.worldGroup);
    this.avatarGroup=new THREE.Group();this.scene.add(this.avatarGroup);
    this.localAvatar=makeAvatar('local');this.avatarGroup.add(this.localAvatar);
    this.buildMap(this.map);this.resizeObserver=new ResizeObserver(()=>this.resize());this.resizeObserver.observe(mount);
    this.animate=this.animate.bind(this);this.frame=requestAnimationFrame(this.animate);
  }
  static get mapLabels(){return MAP_LABELS;}
  setLocal(id, outfit){this.localId=String(id);this.avatarGroup.remove(this.localAvatar);this.localAvatar=makeAvatar(id,outfit);this.avatarGroup.add(this.localAvatar);}
  setOutfit(outfit){this.avatarGroup.remove(this.localAvatar);this.localAvatar=makeAvatar(this.localId||'local',outfit);this.avatarGroup.add(this.localAvatar);}
  setMap(map){if(this.map===map)return;this.map=map;this.buildMap(map);}
  buildMap(map){
    this.worldGroup.clear();
    const palettes={forest:{ground:0x607d62,fog:0x9eb5ae,tree:0x345e43,leaf:0x426f4c,rock:0x737d75},village:{ground:0x9a8e72,fog:0xb6b09b,tree:0x466348,leaf:0x54734c,rock:0x77746a},warehouse:{ground:0x626d70,fog:0x98a2a2,tree:0x536064,leaf:0x63716f,rock:0x60686a},ruins:{ground:0x8b846f,fog:0xb2aa93,tree:0x5c6950,leaf:0x69744e,rock:0x807866},warzone:{ground:0x77736d,fog:0xa9a49c,tree:0x5d6259,leaf:0x68715f,rock:0x696b69},base:{ground:0x7a8378,fog:0xaeb6ab,tree:0x4f6856,leaf:0x5b765e,rock:0x727b78}};
    const p=palettes[map]||palettes.forest;
    this.scene.background.setHex(p.fog);this.scene.fog.color.setHex(p.fog);this.scene.fog.near=40;this.scene.fog.far=116;
    const ground=new THREE.Mesh(new THREE.PlaneGeometry(115,115),mat(p.ground));ground.rotation.x=-Math.PI/2;ground.receiveShadow=true;this.worldGroup.add(ground);
    const grid=new THREE.GridHelper(112,56,0xffffff,0xffffff);grid.position.y=.018;grid.material.transparent=true;grid.material.opacity=.035;this.worldGroup.add(grid);
    // Main visible cover and structures, with broad placement matching server sight blockers.
    if(map==='forest'){
      const rng=seeded(91);for(let i=0;i<38;i++){let x=(rng()-.5)*94,z=(rng()-.5)*94;if(Math.hypot(x,z)<8)continue;this.tree(x,z,1.2+rng()*.8,p);}
      [[9,8,2],[-12,-7,2.5],[2,-16,2],[-18,14,2.4]].forEach(([x,z,r])=>this.rock(x,z,r,p));
      for(let i=0;i<18;i++){const x=(rng()-.5)*90,z=(rng()-.5)*90;this.rock(x,z,.35+rng()*.45,p);}
    }else if(map==='village'){
      [[10,8],[-12,-8],[16,-16],[-18,16]].forEach(([x,z],i)=>this.house(x,z,i,p));
      const rng=seeded(32);for(let i=0;i<20;i++){let x=(rng()-.5)*90,z=(rng()-.5)*90;if(Math.hypot(x,z)<12)continue;this.tree(x,z,.8+rng()*.45,p);}
      for(let i=0;i<16;i++)this.rock((i-8)*5,Math.sin(i)*24,.5,p);
    }else if(map==='warehouse'){
      [[8,8],[-9,9],[10,-11],[-13,-12]].forEach(([x,z],i)=>{this.warehouseStack(x,z,i);});
      for(let i=-4;i<=4;i++){box(this.worldGroup,i*8,0,-30,5,5,1.2,0x59656a);box(this.worldGroup,i*8,0,30,5,5,1.2,0x59656a);}
      for(let i=0;i<26;i++){const x=((i*17)%82)-41,z=((i*29)%82)-41;if(Math.hypot(x,z)>9)box(this.worldGroup,x,0,z,1.2,1.5,1.2,0x9b744a);}
    }else if(map==='ruins'){
      [[8,8],[-10,10],[12,-13],[-14,-12]].forEach(([x,z],i)=>this.ruin(x,z,i));
      for(let i=0;i<26;i++){let a=i*.9,r=20+(i%4)*5;this.rock(Math.cos(a)*r,Math.sin(a)*r,.65,p);}
    }else if(map==='warzone'){
      [[8,8],[-12,9],[13,-12],[-16,-14]].forEach(([x,z],i)=>this.barricade(x,z,i));
      const rng=seeded(22);for(let i=0;i<34;i++){let x=(rng()-.5)*88,z=(rng()-.5)*88;if(Math.hypot(x,z)<10)continue;this.rock(x,z,.5+rng()*1.3,p);}
      for(let i=0;i<8;i++){box(this.worldGroup,-38+i*10,0,-38,3,.9,1,0x50565a);}
    }else{
      [[10,8],[-12,8],[10,-14],[-14,-14]].forEach(([x,z],i)=>this.baseBuilding(x,z,i));
      for(let i=0;i<8;i++){box(this.worldGroup,-35+i*10,0,27,6,2.3,2,0x66766f);box(this.worldGroup,-35+i*10,0,-27,6,2.3,2,0x66766f);}
      const rng=seeded(13);for(let i=0;i<22;i++){const x=(rng()-.5)*90,z=(rng()-.5)*90;if(Math.hypot(x,z)>12)this.tree(x,z,.55,p);}
    }
    // Map boundary and a central landmark.
    const wallColor=map==='forest'?0x435f45:0x59635e;
    for(let i=0;i<4;i++){const pos=[0,0,0,0];if(i<2)box(this.worldGroup,i===0?0:0,0,i===0?-55:55,110,2,1.5,wallColor);else box(this.worldGroup,i===2?-55:55,0,0,1.5,2,110,wallColor);}
    const centerPad=new THREE.Mesh(new THREE.CylinderGeometry(3.8,4.2,.16,24),mat(map==='forest'?0x7a8f6c:0x687d7b));centerPad.position.y=.08;this.worldGroup.add(centerPad);
    this.localAvatar.position.copy(this.localPosition);this.updateCamera();
  }
  tree(x,z,s,p){
    const trunk=new THREE.Mesh(new THREE.CylinderGeometry(.18*s,.27*s,2.7*s,6),mat(0x604936));trunk.position.set(x,1.35*s,z);trunk.castShadow=true;this.worldGroup.add(trunk);
    for(let i=0;i<3;i++){const crown=new THREE.Mesh(new THREE.ConeGeometry((1.25-i*.18)*s,2.0*s,7),mat(i%2?p.leaf:p.tree));crown.position.set(x,(2.8+i*.72)*s,z);crown.castShadow=true;this.worldGroup.add(crown);}
  }
  rock(x,z,r,p){const mesh=new THREE.Mesh(new THREE.DodecahedronGeometry(r,0),mat(p.rock));mesh.position.set(x,r*.48,z);mesh.rotation.set(.2,.4,.1);mesh.scale.y=.7;mesh.castShadow=true;mesh.receiveShadow=true;this.worldGroup.add(mesh);}
  house(x,z,i,p){
    const c=[0x9b8065,0x827c69,0x9a927c,0x6c7a75][i%4];box(this.worldGroup,x,0,z,8,4.2,7,c);
    const roof=new THREE.Mesh(new THREE.ConeGeometry(6.3,2.2,4),mat(0x504c49));roof.position.set(x,5,z);roof.rotation.y=Math.PI/4;roof.castShadow=true;this.worldGroup.add(roof);
    box(this.worldGroup,x,0,z+3.56,1.2,2.4,.12,0x3c4849);box(this.worldGroup,x-2.5,1.8,z+3.62,1.1,1,.15,0x5b8980);box(this.worldGroup,x+2.5,1.8,z+3.62,1.1,1,.15,0x5b8980);
  }
  warehouseStack(x,z,i){
    const colors=[0x91734e,0x65777b,0x8f5e4d,0x75816c];
    box(this.worldGroup,x,0,z,5,2.6,4,colors[i%4]);box(this.worldGroup,x+1.7,2.6,z-.5,2,2.2,2,colors[(i+1)%4]);
    box(this.worldGroup,x-4,0,z+5,2.5,1.6,2.5,0x9b805e);
  }
  ruin(x,z,i){
    const stone=0x827e70;box(this.worldGroup,x,0,z,6,2.2,1,stone);box(this.worldGroup,x-2.6,0,z,1,5.5,1,stone);box(this.worldGroup,x+2.6,0,z,1,4.2,1,stone);
    if(i%2===0)box(this.worldGroup,x,5.2,z,6,1,1,stone);
  }
  barricade(x,z,i){
    box(this.worldGroup,x,0,z,5,1.5,1.6,0x777a73,i*.45);box(this.worldGroup,x+3,0,z+2,2.2,1.1,2,0x646968,-.3);
    box(this.worldGroup,x-2,0,z-2,1.2,.9,2,0x8a775f,.2);
  }
  baseBuilding(x,z,i){
    const c=i%2?0x707c78:0x687a78;box(this.worldGroup,x,0,z,8,4.5,7,c);
    box(this.worldGroup,x,4.5,z,8,.35,7,0x434f51);
    box(this.worldGroup,x,0,z+3.58,1.5,2.5,.2,0x34464a);
    box(this.worldGroup,x-2.6,1.7,z+3.7,1.1,1.0,.18,0x8da6a0);
  }
  setPlayers(players,you){
    const keep=new Set();
    for(const p of players||[]){if(String(p.id)===String(this.localId)){if(p.position)this.localPosition.set(p.position.x||0,p.position.y||0,p.position.z||0);if(Number.isFinite(p.yaw))this.yaw=p.yaw;this.localAvatar.visible=p.alive!==false&&!this.firstPerson;this.localAvatar.userData.crouch=!!p.crouch;this.localAvatar.userData.prone=!!p.prone;this.localAvatar.userData.moving=!!p.moving;continue;}keep.add(String(p.id));let avatar=this.avatars.get(String(p.id));if(!avatar){avatar=makeAvatar(p.id,p.outfit||{});this.avatarGroup.add(avatar);this.avatars.set(String(p.id),avatar);}
      avatar.visible=p.alive!==false;avatar.position.set(p.position?.x||0,p.position?.y||0,p.position?.z||0);avatar.rotation.y=p.yaw||0;
      avatar.userData.crouch=!!p.crouch;avatar.userData.prone=!!p.prone;avatar.userData.moving=!!p.moving;avatar.userData.role=p.role;
    }
    for(const [id,avatar] of this.avatars)if(!keep.has(id)){this.avatarGroup.remove(avatar);this.avatars.delete(id);}
    if(you?.position){this.localPosition.set(you.position.x||0,you.position.y||0,you.position.z||0);}
  }
  setLocalState(state){
    if(!state)return;
    if(state.position)this.localPosition.set(state.position.x||0,state.position.y||0,state.position.z||0);
    if(Number.isFinite(state.yaw))this.yaw=state.yaw;
    this.localAvatar.visible=state.alive!==false&&!this.firstPerson;
    this.localAvatar.rotation.y=this.yaw;
    this.localAvatar.userData.crouch=!!state.crouch;this.localAvatar.userData.prone=!!state.prone;this.localAvatar.userData.moving=!!state.moving;
  }
  setInput(input){this.input={...this.input,...input};}
  rotateCamera(dx,dy){this.yaw-=dx*.004;this.pitch=clamp(this.pitch+dy*.003,-.9,.42);}
  toggleCamera(){this.firstPerson=!this.firstPerson;this.localAvatar.visible=!this.firstPerson;this.onCameraChange(this.firstPerson);return this.firstPerson;}
  aimDirection(){const cp=Math.cos(this.pitch);return new THREE.Vector3(-Math.sin(this.yaw)*cp,Math.sin(this.pitch),-Math.cos(this.yaw)*cp).normalize().toJSON();}
  updateCamera(){
    const target=this.localPosition.clone();target.y+=this.input.prone ? .85 : this.input.crouch ? 1.1 : 1.55;
    if(this.firstPerson){this.camera.position.copy(target);target.y+=.05;}
    else{const cp=Math.cos(this.pitch);const offset=new THREE.Vector3(Math.sin(this.yaw)*7.2*cp,2.6-Math.sin(this.pitch)*5,Math.cos(this.yaw)*7.2*cp);this.camera.position.copy(target).add(offset);}
    this.camera.lookAt(target);
  }
  animate(){
    if(!this.running)return;this.frame=requestAnimationFrame(this.animate);const dt=Math.min(this.clock.getDelta(),.05);const time=this.clock.elapsedTime;
    const isMoving=Math.hypot(this.input.x||0,this.input.z||0)>.08;
    this.localAvatar.position.copy(this.localPosition);this.localAvatar.rotation.y=this.yaw;
    this.animateAvatar(this.localAvatar,isMoving,time,this.input);
    for(const avatar of this.avatars.values())this.animateAvatar(avatar,avatar.userData.moving,time,{crouch:avatar.userData.crouch,prone:avatar.userData.prone});
    const forward=new THREE.Vector3(-Math.sin(this.yaw),0,-Math.cos(this.yaw));const right=new THREE.Vector3(Math.cos(this.yaw),0,-Math.sin(this.yaw));
    const movement=right.multiplyScalar(this.input.x||0).add(forward.multiplyScalar(-(this.input.z||0)));
    if(movement.lengthSq()>1)movement.normalize();const speed=this.input.prone?1.15:this.input.crouch?2.15:this.input.sprint?7.2:4.6;
    // Lightweight client prediction; the server remains authoritative and corrects position.
    this.localPosition.addScaledVector(movement,speed*dt);
    if(this.input.jump&&!this.jumpWasDown&&this.grounded){this.jumpVelocity=5.2;this.grounded=false;}
    this.jumpWasDown=!!this.input.jump;
    if(!this.grounded||this.localPosition.y>0){this.jumpVelocity-=13.5*dt;this.localPosition.y+=this.jumpVelocity*dt;if(this.localPosition.y<=0){this.localPosition.y=0;this.jumpVelocity=0;this.grounded=true;this.jumpWasDown=false;}}
    this.localPosition.x=clamp(this.localPosition.x,-48,48);this.localPosition.z=clamp(this.localPosition.z,-48,48);
    this.updateCamera();this.renderer.render(this.scene,this.camera);
  }
  animateAvatar(avatar,moving,time,input={}){
    const {arms,legs,torso}=avatar.userData;if(!arms)return;
    const phase=time*(input.sprint?12:8);const swing=moving?Math.sin(phase)*.55:Math.sin(time*1.3)*.035;
    legs[0].rotation.x=swing;legs[1].rotation.x=-swing;arms[0].rotation.x=-swing*.65;arms[1].rotation.x=swing*.65;
    const target=input.prone ? .38 : input.crouch ? .72 : 1;
    avatar.scale.y+=(target-avatar.scale.y)*.15;torso.rotation.x=input.prone?Math.PI/2.4:0;
  }
  resize(){const w=this.mount.clientWidth||window.innerWidth,h=this.mount.clientHeight||window.innerHeight;this.camera.aspect=w/h;this.camera.updateProjectionMatrix();this.renderer.setSize(w,h);this.renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));}
  dispose(){this.running=false;cancelAnimationFrame(this.frame);this.resizeObserver?.disconnect();this.renderer.dispose();this.mount.replaceChildren();}
}
