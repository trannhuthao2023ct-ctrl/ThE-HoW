/**
 * THE HOW Studio — deterministic fixed-step AABB physics core.
 * Lightweight starter physics for editor previews; not a replacement for Havok/Bullet.
 */
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const vec3=v=>[Number(v?.[0])||0,Number(v?.[1])||0,Number(v?.[2])||0];
const cloneBody=b=>({...b,position:[...b.position],velocity:[...b.velocity],halfExtents:[...b.halfExtents]});
const pairKey=(a,b)=>a<b?a+"|"+b:b+"|"+a;

export function createPhysicsWorld({gravity=[0,-9.81,0],fixedDelta=1/60,maxSubSteps=8,groundY=0}={}){
  const bodies=new Map(),activePairs=new Set(),events=[];
  const g=vec3(gravity),dt=clamp(Number(fixedDelta)||1/60,1/240,1/20),maxSteps=clamp(Math.floor(maxSubSteps)||8,1,16);
  let accumulator=0,tick=0;
  const inverseMass=b=>b.type==="dynamic"?1/Math.max(.0001,b.mass):0;
  function addBody(input={}){
    if(!input.id)throw new Error("Physics body requires an id");
    if(bodies.has(input.id))throw new Error("Physics body already exists: "+input.id);
    const type=["static","dynamic","kinematic"].includes(input.type)?input.type:"static";
    const body={
      id:String(input.id),type,position:vec3(input.position),velocity:vec3(input.velocity),
      halfExtents:vec3(input.halfExtents||[.5,.5,.5]).map(v=>Math.max(.001,Math.abs(v))),
      mass:Math.max(.0001,Number(input.mass)||1),restitution:clamp(Number(input.restitution)||0,0,1),
      friction:clamp(Number(input.friction??.65),0,1),linearDamping:clamp(Number(input.linearDamping)||0,0,20),
      trigger:!!input.trigger,sleeping:false
    };
    bodies.set(body.id,body);return cloneBody(body);
  }
  function removeBody(id){activePairs.forEach(k=>{if(k.split("|").includes(id))activePairs.delete(k)});return bodies.delete(id)}
  function getBody(id){const b=bodies.get(id);return b?cloneBody(b):null}
  function setVelocity(id,value){const b=bodies.get(id);if(!b)throw new Error("Unknown physics body: "+id);b.velocity=vec3(value);b.sleeping=false}
  function setPosition(id,value){const b=bodies.get(id);if(!b)throw new Error("Unknown physics body: "+id);b.position=vec3(value);b.sleeping=false}
  function emit(type,a,b,normal=[0,1,0]){events.push({type,a,b,normal:[...normal],tick})}
  function integrate(b,step){
    if(b.type!=="dynamic"||b.sleeping)return;
    for(let i=0;i<3;i++)b.velocity[i]+=g[i]*step;
    const damp=Math.exp(-b.linearDamping*step);
    for(let i=0;i<3;i++){b.velocity[i]*=damp;b.position[i]+=b.velocity[i]*step}
    const floor=groundY+b.halfExtents[1];
    if(b.position[1]<floor){
      b.position[1]=floor;
      if(b.velocity[1]<0)b.velocity[1]=-b.velocity[1]*b.restitution;
      const drag=Math.max(0,1-b.friction*step*7);
      b.velocity[0]*=drag;b.velocity[2]*=drag;
      if(Math.abs(b.velocity[1])<.04&&Math.hypot(b.velocity[0],b.velocity[2])<.04){b.velocity=[0,0,0];b.sleeping=true}
    }
  }
  function resolvePair(a,b){
    const delta=a.position.map((v,i)=>b.position[i]-v);
    const overlap=delta.map((v,i)=>a.halfExtents[i]+b.halfExtents[i]-Math.abs(v));
    if(overlap.some(v=>v<=0))return null;
    let axis=overlap.indexOf(Math.min(...overlap));
    const normal=[0,0,0];normal[axis]=delta[axis]>=0?1:-1;
    const key=pairKey(a.id,b.id);
    if(a.trigger||b.trigger){if(!activePairs.has(key))emit("trigger-enter",a.id,b.id,normal);return key}
    const invA=inverseMass(a),invB=inverseMass(b),sum=invA+invB;
    if(sum>0){
      const penetration=overlap[axis]+.0001;
      for(let i=0;i<3;i++){a.position[i]-=normal[i]*penetration*(invA/sum);b.position[i]+=normal[i]*penetration*(invB/sum)}
      const relative=b.velocity.map((v,i)=>v-a.velocity[i]),along=relative[axis]*normal[axis];
      if(along<0){
        const restitution=Math.min(a.restitution,b.restitution),impulse=-(1+restitution)*along/sum;
        for(let i=0;i<3;i++){a.velocity[i]-=normal[i]*impulse*invA;b.velocity[i]+=normal[i]*impulse*invB}
        const friction=Math.sqrt(a.friction*b.friction),tangent=relative.map((v,i)=>v-normal[i]*along),tl=Math.hypot(...tangent);
        if(tl>1e-8){const maxFriction=impulse*friction,scale=Math.min(maxFriction/tl,1)/sum;for(let i=0;i<3;i++){a.velocity[i]+=tangent[i]*scale*invA;b.velocity[i]-=tangent[i]*scale*invB}}
      }
      a.sleeping=false;b.sleeping=false;
    }
    if(!activePairs.has(key))emit("collision-enter",a.id,b.id,normal);
    return key;
  }
  function fixedStep(){
    tick++;events.length=0;
    for(const body of bodies.values())integrate(body,dt);
    const now=new Set(),list=[...bodies.values()];
    for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++){
      const key=resolvePair(list[i],list[j]);if(key)now.add(key);
    }
    for(const key of activePairs)if(!now.has(key)){const [a,b]=key.split("|");emit("collision-exit",a,b)}
    activePairs.clear();now.forEach(k=>activePairs.add(k));
    return {tick,events:events.map(e=>({...e,normal:[...e.normal]}))};
  }
  function advance(delta){
    accumulator+=clamp(Number(delta)||0,0,.25);let steps=0;const frameEvents=[];
    while(accumulator>=dt&&steps<maxSteps){const result=fixedStep();frameEvents.push(...result.events);accumulator-=dt;steps++}
    if(steps===maxSteps)accumulator=Math.min(accumulator,dt);
    events.length=0;events.push(...frameEvents);
    return {steps,alpha:accumulator/dt,tick,events:frameEvents.map(e=>({...e,normal:[...e.normal]}))};
  }
  return {
    addBody,removeBody,getBody,setVelocity,setPosition,
    step:fixedStep,advance,
    getBodies:()=>[...bodies.values()].map(cloneBody),
    getEvents:()=>events.map(e=>({...e,normal:[...e.normal]})),
    get tick(){return tick},get fixedDelta(){return dt}
  };
}
