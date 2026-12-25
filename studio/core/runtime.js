/**
 * THE HOW Studio — isolated play-mode runtime.
 * Runs a copy of a serialized Scene and never mutates the editor's source scene.
 */
import { createPhysicsWorld } from "./physics.js";

const clone=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));
const flatten=e=>({id:e.id,name:e.name,parent:e.parent,...clone(e.components||{})});

export function createRuntime(sceneSnapshot,{gravity=[0,-9.81,0],fixedDelta=1/60,maxSubSteps=8}={}){
  const source=typeof sceneSnapshot==="string"?JSON.parse(sceneSnapshot):clone(sceneSnapshot);
  if(!source||source.version!==1||!source.entities)throw new Error("Runtime received an invalid scene snapshot");
  const initial=clone(source);
  let state=clone(source),status="stopped",lastEvents=[],elapsed=0;
  let world;
  function buildPhysics(){
    world=createPhysicsWorld({gravity,fixedDelta,maxSubSteps});
    for(const entity of Object.values(state.entities)){
      const c=entity.components||{},p=c.physics;
      if(!p?.enabled)continue;
      const scale=Array.isArray(c.scale)?c.scale:[1,1,1];
      world.addBody({
        id:entity.id,type:p.bodyType||"static",position:c.pos||[0,0,0],
        halfExtents:p.halfExtents||scale.map(v=>Math.max(.05,Math.abs(v)*.5)),
        mass:p.mass,restitution:p.restitution,friction:p.friction,
        linearDamping:p.linearDamping,velocity:p.velocity,trigger:p.trigger
      });
    }
  }
  function syncPhysics(){
    for(const body of world.getBodies()){
      const entity=state.entities[body.id];if(!entity)continue;
      entity.components.pos=[...body.position];
      entity.components.velocity=[...body.velocity];
    }
  }
  buildPhysics();
  return {
    start(){if(status==="stopped"){state=clone(initial);buildPhysics();elapsed=0;lastEvents=[]}status="running";return status},
    pause(){if(status==="running")status="paused";return status},
    resume(){if(status==="paused")status="running";return status},
    stop(){status="stopped";state=clone(initial);buildPhysics();elapsed=0;lastEvents=[];return status},
    update(deltaSeconds){
      if(status!=="running")return {status,steps:0,events:[]};
      const result=world.advance(deltaSeconds);syncPhysics();elapsed+=Math.max(0,Number(deltaSeconds)||0);
      lastEvents=result.events;
      return {status,steps:result.steps,elapsed,tick:result.tick,events:lastEvents};
    },
    step(){
      if(status==="stopped")this.start();
      if(status==="running")this.pause();
      const result=world.step();syncPhysics();elapsed+=world.fixedDelta;lastEvents=result.events;
      return {status,elapsed,tick:result.tick,events:lastEvents};
    },
    getEntities:()=>Object.values(state.entities).map(flatten),
    getTransforms:()=>Object.values(state.entities).filter(e=>e.components?.physics?.enabled).map(e=>({id:Object.keys(state.entities).find(k=>state.entities[k]===e),pos:[...(e.components.pos||[0,0,0])],velocity:[...(e.components.velocity||[0,0,0])]})),
    getEntity:id=>state.entities[id]?flatten(state.entities[id]):null,
    getEvents:()=>clone(lastEvents),
    getSnapshot:()=>clone(state),
    get status(){return status},
    get elapsed(){return elapsed}
  };
}
