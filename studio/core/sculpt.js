/**
 * THE HOW Studio — editable triangle-soup sculpt geometry.
 * Geometry layout: [px,py,pz,nx,ny,nz] per triangle vertex.
 */
const keyOf = (x,y,z) => [x,y,z].map(v => Math.round(v*1e5)).join(",");

function makeGeometry(type, divisions = 20) {
  const out = [];
  const pushTri = (a,b,c) => {
    const ab=[b[0]-a[0],b[1]-a[1],b[2]-a[2]], ac=[c[0]-a[0],c[1]-a[1],c[2]-a[2]];
    let n=[ab[1]*ac[2]-ab[2]*ac[1],ab[2]*ac[0]-ab[0]*ac[2],ab[0]*ac[1]-ab[1]*ac[0]];
    const len=Math.hypot(...n)||1; n=n.map(v=>v/len);
    for(const p of [a,b,c]) out.push(...p,...n);
  };
  if(type === "Tree") {
    const lat=divisions*2, lon=divisions*3;
    const point=(i,j)=>{const v=i/lat*Math.PI,u=j/lon*Math.PI*2;return [-Math.cos(u)*Math.sin(v)*.82,1+Math.cos(v)*.82,Math.sin(u)*Math.sin(v)*.82]};
    for(let i=0;i<lat;i++) for(let j=0;j<lon;j++){const a=point(i,j),b=point(i+1,j),c=point(i+1,j+1),d=point(i,j+1);pushTri(a,b,d);pushTri(b,c,d);}
    const seg=divisions*2,rad=.15,y0=-1,y1=.55;
    for(let i=0;i<seg;i++){const a=i/seg*Math.PI*2,b=(i+1)/seg*Math.PI*2,p0=[Math.cos(a)*rad,y0,Math.sin(a)*rad],p1=[Math.cos(b)*rad,y0,Math.sin(b)*rad],p2=[Math.cos(b)*rad,y1,Math.sin(b)*rad],p3=[Math.cos(a)*rad,y1,Math.sin(a)*rad];pushTri(p0,p2,p1);pushTri(p0,p3,p2);}
  } else if(type === "Sphere" || type === "Rock") {
    const lat=divisions*2, lon=divisions*3;
    const point=(i,j)=>{const v=i/lat*Math.PI,u=j/lon*Math.PI*2;return [-Math.cos(u)*Math.sin(v),Math.cos(v),Math.sin(u)*Math.sin(v)]};
    for(let i=0;i<lat;i++) for(let j=0;j<lon;j++){
      const a=point(i,j),b=point(i+1,j),c=point(i+1,j+1),d=point(i,j+1);
      pushTri(a,b,d);pushTri(b,c,d);
    }
  } else {
    const faces=[
      {n:[1,0,0],u:[0,0,-1],v:[0,1,0]},
      {n:[-1,0,0],u:[0,0,1],v:[0,1,0]},
      {n:[0,1,0],u:[1,0,0],v:[0,0,-1]},
      {n:[0,-1,0],u:[1,0,0],v:[0,0,1]},
      {n:[0,0,1],u:[1,0,0],v:[0,1,0]},
      {n:[0,0,-1],u:[-1,0,0],v:[0,1,0]}
    ];
    for(const f of faces) for(let y=0;y<divisions;y++) for(let x=0;x<divisions;x++){
      const p=(xx,yy)=>f.n.map((v,k)=>v+f.u[k]*(-1+2*xx/divisions)+f.v[k]*(-1+2*yy/divisions));
      const a=p(x,y),b=p(x+1,y),c=p(x+1,y+1),d=p(x,y+1);
      pushTri(a,b,c);pushTri(a,c,d);
    }
  }
  return out;
}

function rebuildNormals(g) {
  const sums=new Map(), positions=[];
  for(let i=0;i<g.length;i+=18){
    const a=[g[i],g[i+1],g[i+2]],b=[g[i+6],g[i+7],g[i+8]],c=[g[i+12],g[i+13],g[i+14]];
    const ab=b.map((v,k)=>v-a[k]),ac=c.map((v,k)=>v-a[k]);
    let n=[ab[1]*ac[2]-ab[2]*ac[1],ab[2]*ac[0]-ab[0]*ac[2],ab[0]*ac[1]-ab[1]*ac[0]];
    const l=Math.hypot(...n)||1;n=n.map(v=>v/l);
    for(let j=0;j<3;j++){
      const off=i+j*6,key=keyOf(g[off],g[off+1],g[off+2]);
      const s=sums.get(key)||[0,0,0];s[0]+=n[0];s[1]+=n[1];s[2]+=n[2];sums.set(key,s);positions.push([off,key]);
    }
  }
  for(const [off,key] of positions){const n=sums.get(key),l=Math.hypot(...n)||1;g[off+3]=n[0]/l;g[off+4]=n[1]/l;g[off+5]=n[2]/l;}
}

function sculptGeometry(source, center, radius, strength, mode) {
  const g=source.slice(), groups=new Map(), adjacency=new Map();
  for(let i=0;i<g.length;i+=6){
    const key=keyOf(g[i],g[i+1],g[i+2]);
    if(!groups.has(key)) groups.set(key,{p:[g[i],g[i+1],g[i+2]],offsets:[]});
    groups.get(key).offsets.push(i);
  }
  const keys=[...groups.keys()];
  for(let i=0;i<g.length;i+=18){
    const tri=[0,6,12].map(j=>keyOf(g[i+j],g[i+j+1],g[i+j+2]));
    for(const k of tri){if(!adjacency.has(k))adjacency.set(k,new Set());for(const other of tri)if(other!==k)adjacency.get(k).add(other);}
  }
  const falloff=d=>{const t=Math.max(0,1-d/radius);return t*t*(3-2*t)};
  const edits=new Map();
  for(const k of keys){
    const group=groups.get(k),p=group.p,dist=Math.hypot(p[0]-center[0],p[1]-center[1],p[2]-center[2]);
    if(dist>radius)continue;
    const w=falloff(dist),len=Math.hypot(...p)||1,n=p.map(v=>v/len);let q=[...p];
    if(mode==="smooth"||mode==="polish"||mode==="file"){
      const near=[...(adjacency.get(k)||[])].map(nk=>groups.get(nk).p);
      if(near.length){const avg=[0,1,2].map(j=>near.reduce((sum,v)=>sum+v[j],0)/near.length);const amount=(mode==="polish"?.82:mode==="file"?.58:.42)*w*strength;q=q.map((v,j)=>v+(avg[j]-v)*amount);if(mode==="file")q=q.map((v,j)=>v-n[j]*.035*w*strength);}
    } else if(mode==="flatten"){
      const target=Math.hypot(...center)||1;const amount=.65*w*strength;q=q.map((v,j)=>v+(n[j]*target-v)*amount);
    } else if(mode==="engrave"||mode==="inflate"){
      const sign=mode==="inflate"?1:-1,amount=sign*.42*w*strength;q=q.map((v,j)=>v+n[j]*amount);
    } else if(mode==="texture"){
      const wave=Math.sin(p[0]*31+p[1]*19)*Math.cos(p[2]*27-p[1]*13)*.11*w*strength;q=q.map((v,j)=>v+n[j]*wave);
    } else if(mode==="flattenPlane"){
      const amount=.8*w*strength;q[1]+=(center[1]-q[1])*amount;
    }
    edits.set(k,q);
  }
  for(const [k,q] of edits){for(const off of groups.get(k).offsets){g[off]=q[0];g[off+1]=q[1];g[off+2]=q[2];}}
  rebuildNormals(g);
  return g;
}

export { makeGeometry, sculptGeometry };
