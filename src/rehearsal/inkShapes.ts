/** Geometry operates in screen pixels, so a circle stays circular on tall scores. */
export type ShapeKind = 'line' | 'circle' | 'ellipse' | 'triangle' | 'square' | 'rectangle' | 'quadrilateral';
type P = [number, number];
type Shape = { kind: ShapeKind; points: P[] };
const dist = (a: P, b: P) => Math.hypot(a[0]-b[0], a[1]-b[1]);
const dot = (a: P, b: P) => a[0]*b[0]+a[1]*b[1];
const sub = (a: P, b: P): P => [a[0]-b[0],a[1]-b[1]];
const unit = (p: P): P => { const l = Math.hypot(...p) || 1; return [p[0]/l,p[1]/l]; };
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi,n));
function segmentDistance(p: P,a: P,b: P) {
  const v = sub(b,a), w = sub(p,a), t = clamp(dot(v,w)/(dot(v,v)||1),0,1);
  return Math.hypot(w[0]-v[0]*t,w[1]-v[1]*t);
}
function simplify(points: P[], tolerance: number): P[] {
  if (points.length <= 2) return points;
  let best = 0, index = 0;
  for (let i=1;i<points.length-1;i++) {
    const d = segmentDistance(points[i],points[0],points[points.length-1]);
    if (d>best) {best=d;index=i;}
  }
  if (best<=tolerance) return [points[0],points[points.length-1]];
  return [...simplify(points.slice(0,index+1),tolerance).slice(0,-1),...simplify(points.slice(index),tolerance)];
}
function perimeter(points: P[]) {
  return points.slice(1).reduce((sum,p,i)=>sum+dist(p,points[i]),0);
}
function uniform(points: P[], steps = 96): P[] {
  const length=perimeter(points);
  if (!length) return [points[0]];
  const result: P[]=[points[0]];
  let travelled=0, j=1;
  for(let k=1;k<steps;k++){
    const target=length*k/steps;
    while(j<points.length-1 && travelled+dist(points[j-1],points[j])<target){
      travelled+=dist(points[j-1],points[j]);j++;
    }
    const a=points[j-1],b=points[j],t=clamp((target-travelled)/(dist(a,b)||1),0,1);
    result.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);
  }
  result.push(points[points.length-1]);return result;
}
function polygonError(points:P[], corners:P[]) {
  return Math.sqrt(points.reduce((sum,p)=>sum+Math.min(...corners.map((a,i)=>segmentDistance(p,a,corners[(i+1)%corners.length])))**2,0)/points.length);
}
function convex(corners:P[]) {
  const signs=corners.map((a,i)=>{
    const b=corners[(i+1)%corners.length],c=corners[(i+2)%corners.length];
    const u=sub(b,a),v=sub(c,b);return u[0]*v[1]-u[1]*v[0];
  });
  return signs.every(x=>x>0)||signs.every(x=>x<0);
}
function closed(points:P[]):P[]{ return [...points,points[0]]; }

/** Conservative one-stroke recognizer. A failed match leaves handwriting alone. */
export function recognizeShape(raw: P[]): Shape | null {
  if(raw.length<4)return null;
  const points=uniform(raw);
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
  const w=maxX-minX,h=maxY-minY,diagonal=Math.hypot(w,h),length=perimeter(points);
  const first=points[0],last=points[points.length-1],gap=dist(first,last);
  if(diagonal<20 || length<20)return null;
  // Lines also require a hold and must be direct, rather than an elongated scribble.
  if(gap>diagonal*.78 && length/gap<1.12 && Math.max(...points.map(p=>segmentDistance(p,first,last)))<Math.max(2.5,diagonal*.045)){
    const angle=Math.atan2(last[1]-first[1],last[0]-first[0]),axis=Math.round(angle/(Math.PI/4))*Math.PI/4;
    const a=Math.abs(angle-axis)<Math.PI/45?axis:angle;
    return {kind:'line',points:[first,[first[0]+Math.cos(a)*gap,first[1]+Math.sin(a)*gap]]};
  }
  if(gap>Math.max(9,diagonal*.17) || Math.min(w,h)<13 || length<diagonal*1.8)return null;
  // Break the loop at its farthest point so the arbitrary start does not bias RDP.
  const loop=points.slice(0,-1);
  let far=1;
  for(let j=2;j<loop.length;j++)if(dist(loop[0],loop[j])>dist(loop[0],loop[far]))far=j;
  const tolerance=Math.max(2,diagonal*.046);
  let corners=[...simplify(loop.slice(0,far+1),tolerance).slice(0,-1),
    ...simplify([...loop.slice(far),loop[0]],tolerance).slice(0,-1)];
  // Drop a redundant corner when the stroke began midway along an edge.
  for(let changed=true;changed && corners.length>3;){
    changed=false;
    for(let j=0;j<corners.length;j++){
      const a=corners[(j+corners.length-1)%corners.length],b=corners[j],c=corners[(j+1)%corners.length];
      if(segmentDistance(b,a,c)<tolerance*.82){corners=corners.filter((_,n)=>n!==j);changed=true;break;}
    }
  }
  if((corners.length===3 || corners.length===4) && convex(corners)){
    const error=polygonError(points,corners),edges=corners.map((a,j)=>dist(a,corners[(j+1)%corners.length]));
    const ratio=length/perimeter(closed(corners));
    if(error<Math.max(2.2,diagonal*.034) && Math.min(...edges)>diagonal*.15 && ratio>.88 && ratio<1.22){
      if(corners.length===3) return {kind:'triangle',points:closed(corners)};
      const vectors=corners.map((a,j)=>unit(sub(corners[(j+1)%4],a)));
      const right=vectors.every((v,j)=>Math.abs(dot(v,vectors[(j+1)%4]))<.38);
      if(right && dot(vectors[0],vectors[2])<-.88 && dot(vectors[1],vectors[3])<-.88){
        const center:P=[corners.reduce((a,p)=>a+p[0],0)/4,corners.reduce((a,p)=>a+p[1],0)/4];
        let u=unit(sub(vectors[0],vectors[2]));
        const angle=Math.atan2(u[1],u[0]),axis=Math.round(angle/(Math.PI/2))*Math.PI/2;
        if(Math.abs(angle-axis)<Math.PI/36)u=[Math.cos(axis),Math.sin(axis)];
        const v:P=[-u[1],u[0]];
        let rx=(edges[0]+edges[2])/4,ry=(edges[1]+edges[3])/4;
        const square=rx/ry>.82 && rx/ry<1.22;
        if(square)rx=ry=(rx+ry)/2;
        const rect:P[]=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>[center[0]+a*rx*u[0]+b*ry*v[0],center[1]+a*rx*u[1]+b*ry*v[1]]);
        if(polygonError(points,rect)<diagonal*.075)return {kind:square?'square':'rectangle',points:closed(rect)};
      }
      return {kind:'quadrilateral',points:closed(corners)};
    }
  }
  // Radial residual distinguishes smooth loops from irregular polygons.
  const cx=(minX+maxX)/2,cy=(minY+maxY)/2,rx=w/2,ry=h/2;
  const angles=points.map(p=>Math.atan2((p[1]-cy)/ry,(p[0]-cx)/rx));
  const radii=points.map(p=>Math.hypot((p[0]-cx)/rx,(p[1]-cy)/ry));
  const radialError=Math.sqrt(radii.reduce((sum,r)=>sum+(r-1)**2,0)/radii.length);
  let turn=0,absoluteTurn=0;
  for(let j=1;j<angles.length;j++){
    let a=angles[j]-angles[j-1];if(a>Math.PI)a-=2*Math.PI;if(a< -Math.PI)a+=2*Math.PI;
    turn+=a;absoluteTurn+=Math.abs(a);
  }
  if(radialError>.14 || Math.abs(turn)<Math.PI*1.65 || Math.abs(turn)>Math.PI*2.35 || absoluteTurn>Math.abs(turn)*1.22)return null;
  const circle=w/h>.78 && w/h<1.28;
  const a=circle?(rx+ry)/2:rx,b=circle?a:ry;
  const result:P[]=Array.from({length:48},(_,j)=>[cx+a*Math.cos(j*Math.PI/24),cy+b*Math.sin(j*Math.PI/24)]);
  return {kind:circle?'circle':'ellipse',points:closed(result)};
}
