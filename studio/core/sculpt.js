/**
 * THE HOW Studio — editable triangle-soup sculpt geometry.
 * Layout: [px,py,pz,nx,ny,nz] per triangle vertex.
 */
const keyOf=(x,y,z)=>[x,y,z].map(v=>Math.round(v*1e5)).join(",");
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const norm=v=>{const l=Math.hypot(...v)||1;return v.map(x=>x/l)};
function makeGeometry(type,divisions=20){
 const out=[];
 const tri=(a,b,c)=>{const ab=b.map((v,i)=>v-a[i]),ac=c.map((v,i)=>v-a[i]);const n=norm([ab[1]*ac[2]-ab[2]*ac[1],ab[2]*ac[0]-ab[0]*ac[2],ab[0]*ac[1]-ab[1]*ac[0]]);for(const p of [a,b,c])out.push(...p,...n)};
 if(type==="Tree"){
  const lat=divisions*2,lon=divisions*3,point=(i,j)=>{const v=i/lat*Math.PI,u=j/lon*Math.PI*2;return[-Math.cos(u)*Math.sin(v)*.82,1+Math.cos(v)*.82,Math.sin(u)*Math.sin(v)*.82]};
  for(let i=0;i<lat;i++)for(let j=0;j<lon;j++){const a=point(i,j),b=point(i+1,j),c=point(i+1,j+1),d=point(i,j+1);tri(a,b,d);tri(b,c,d)}
  const seg=divisions*2,rad=.15,y0=-1,y1=.55;
  for(let i=0;i<seg;i++){const a=i/seg*Math.PI*2,b=(i+1)/seg*Math.PI*2,p0=[Math.cos(a)*rad,y0,Math.sin(a)*rad],p1=[Math.cos(b)*rad,y0,Math.sin(b)*rad],p2=[Math.cos(b)*rad,y1,Math.sin(b)*rad],p3=[Math.cos(a)*rad,y1,Math.sin(a)*rad];tri(p0,p2,p1);tri(p0,p3,p2)}
 }else if(type==="Sphere"||type==="Rock"){
  const lat=divisions*2,lon=divisions*3,point=(i,j)=>{const v=i/lat*Math.PI,u=j/lon*Math.PI*2;return[-Math.cos(u)*Math.sin(v),Math.cos(v),Math.sin(u)*Math.sin(v)]};
  for(let i=0;i<lat;i++)for(let j=0;j<lon;j++){const a=point(i,j),b=point(i+1,j),c=point(i+1,j+1),d=point(i,j+1);tri(a,b,d);tri(b,c,d)}
 }else{
  const faces=[{n:[1,0,0],u:[0,0,-1],v:[0,1,0]},{n:[-1,0,0],u:[0,0,1],v:[0,1,0]},{n:[0,1,0],u:[1,0,0],v:[0,0,-1]},{n:[0,-1,0],u:[1,0,0],v:[0,0,1]},{n:[0,0,1],u:[1,0,0],v:[0,1,0]},{n:[0,0,-1],u:[-1,0,0],v:[0,1,0]}];
  for(const f of faces)for(let y=0;y<divisions;y++)for(let x=0;x<divisions;x++){const p=(xx,yy)=>f.n.map((v,k)=>v+f.u[k]*(-1+2*xx/divisions)+f.v[k]*(-1+2*yy/divisions));const a=p(x,y),b=p(x+1,y),c=p(x+1,y+1),d=p(x,y+1);tri(a,b,c);tri(a,c,d)}
 }
 return out;
}
function rebuildNormals(g){
 const sums=new Map(),refs=[];
 for(let i=0;i<g.length;i+=18){const a=[g[i],g[i+1],g[i+2]],b=[g[i+6],g[i+7],g[i+8]],c=[g[i+12],g[i+13],g[i+14]],ab=b.map((v,k)=>v-a[k]),ac=c.map((v,k)=>v-a[k]),n=norm([ab[1]*ac[2]-ab[2]*ac[1],ab[2]*ac[0]-ab[0]*ac[2],ab[0]*ac[1]-ab[1]*ac[0]]);for(let j=0;j<3;j++){const off=i+j*6,key=keyOf(g[off],g[off+1],g[off+2]),sum=sums.get(key)||[0,0,0];sum[0]+=n[0];sum[1]+=n[1];sum[2]+=n[2];sums.set(key,sum);refs.push([off,key])}}
 for(const [off,key] of refs){const n=norm(sums.get(key));g[off+3]=n[0];g[off+4]=n[1];g[off+5]=n[2]}
}
function sculptGeometry(source,center,radius,strength,mode,direction=[0,0,0],hardness=.35){
 const g=source.slice(),groups=new Map(),adj=new Map();
 for(let i=0;i<g.length;i+=6){const key=keyOf(g[i],g[i+1],g[i+2]);if(!groups.has(key))groups.set(key,{p:[g[i],g[i+1],g[i+2]],n:[g[i+3],g[i+4],g[i+5]],offsets:[]});groups.get(key).offsets.push(i)}
 for(let i=0;i<g.length;i+=18){const tri=[0,6,12].map(j=>keyOf(g[i+j],g[i+j+1],g[i+j+2]));for(const k of tri){if(!adj.has(k))adj.set(k,new Set());for(const other of tri)if(other!==k)adj.get(k).add(other)}}
 const r=Math.max(.001,radius),hard=clamp(hardness,0,.98),dir=norm(direction),hasDir=Math.hypot(...direction)>.00001,centerNormal=norm(center.map(v=>v));
 const falloff=d=>{const t=clamp((1-d/r)/(1-hard),0,1);return t*t*(3-2*t)};
 const edits=new Map();
 for(const [key,node] of groups){
  const p=node.p,d=Math.hypot(p[0]-center[0],p[1]-center[1],p[2]-center[2]);if(d>r)continue;
  const w=falloff(d)*strength,n=norm(node.n.length===3?node.n:p),q=[...p];
  const near=[...(adj.get(key)||[])].map(k=>groups.get(k).p);
  const avg=near.length?[0,1,2].map(j=>near.reduce((s,v)=>s+v[j],0)/near.length):p;
  const amount=w;
  if(mode==="inflate")for(let j=0;j<3;j++)q[j]+=n[j]*amount*.85;
  else if(mode==="engrave")for(let j=0;j<3;j++)q[j]-=n[j]*amount*.85;
  else if(mode==="pull"||mode==="grab"){const v=hasDir?dir:n;for(let j=0;j<3;j++)q[j]+=v[j]*amount*(mode==="pull"?1.8:1.15)}
  else if(mode==="pinch")for(let j=0;j<3;j++)q[j]-=n[j]*amount*.72;
  else if(mode==="crease"){for(let j=0;j<3;j++)q[j]-=n[j]*amount*.62;const ridge=1-Math.abs(d/r);for(let j=0;j<3;j++)q[j]+=n[j]*ridge*amount*.12}
  else if(mode==="file"||mode==="smooth"||mode==="polish"){const k=mode==="file"?.55:mode==="smooth"?.42:.82;for(let j=0;j<3;j++)q[j]+=(avg[j]-p[j])*clamp(k*amount,0,.95);if(mode==="file")for(let j=0;j<3;j++)q[j]-=n[j]*amount*.035}
  else if(mode==="scrape"||mode==="flatten"){const planeN=centerNormal[0]||centerNormal[1]||centerNormal[2]?centerNormal:[0,1,0],dist=(p[0]-center[0])*planeN[0]+(p[1]-center[1])*planeN[1]+(p[2]-center[2])*planeN[2],k=(mode==="scrape"?.95:.72)*amount;for(let j=0;j<3;j++)q[j]-=planeN[j]*dist*k}
  else if(mode==="flattenPlane")q[1]+=(center[1]-q[1])*clamp(.85*amount,0,1);
  else if(mode==="texture"||mode==="noise"){const wave=Math.sin(p[0]*31+p[1]*19)*Math.cos(p[2]*27-p[1]*13),v=wave*(mode==="texture"?.11:.24)*amount;for(let j=0;j<3;j++)q[j]+=n[j]*v}
  edits.set(key,q);
 }
 for(const [key,q] of edits)for(const off of groups.get(key).offsets){g[off]=q[0];g[off+1]=q[1];g[off+2]=q[2]}
 rebuildNormals(g);return g;
}
function subdivideGeometry(source){
 const out=[],mid=(a,b)=>a.map((v,i)=>(v+b[i])*.5);
 for(let i=0;i<source.length;i+=18){
  const a=[source[i],source[i+1],source[i+2]],b=[source[i+6],source[i+7],source[i+8]],c=[source[i+12],source[i+13],source[i+14]],ab=mid(a,b),bc=mid(b,c),ca=mid(c,a);
  for(const p of [a,ab,ca,ab,b,bc,ca,bc,c,ab,bc,ca])out.push(...p,0,0,0);
 }
 rebuildNormals(out);return out;
}
export{makeGeometry,sculptGeometry,subdivideGeometry};
