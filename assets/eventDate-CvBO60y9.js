import{n as g,c as d}from"./main-DFpByJvh.js";/**
 * @license lucide-react v0.487.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const h=[["rect",{width:"14",height:"14",x:"8",y:"8",rx:"2",ry:"2",key:"17jyea"}],["path",{d:"M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2",key:"zix9uf"}]],N=g("copy",h);/**
 * @license lucide-react v0.487.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const f=[["path",{d:"M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0",key:"1r0f0z"}],["circle",{cx:"12",cy:"10",r:"3",key:"ilqhr7"}]],D=g("map-pin",f),l=/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i;function M(e,t){const n=e.match(/^(\d{4})-(\d{2})-(\d{2})/),a=t?.match(l);if(!n)return new Date(e);const[,i,c,o]=n;let r=12,s=0;if(a){r=Number(a[1]),s=Number(a[2]||"0");const m=a[3].toUpperCase();m==="PM"&&r<12&&(r+=12),m==="AM"&&r===12&&(r=0)}return new Date(Number(i),Number(c)-1,Number(o),r,s)}const u=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Chicago",year:"numeric",month:"2-digit",day:"2-digit"});function y(e,t=new Date){return Number.isNaN(e.getTime())?!1:u.format(e)>=u.format(t)}function C(e,t,n=new Date){return e===d.slug?new Date(d.endDate)>=n:y(t,n)}function p(e){return e.toISOString().replace(/-|:|\.\d{3}/g,"")}function P({title:e,start:t,description:n,location:a,durationHours:i=2}){const c=new Date(t.getTime()+i*60*60*1e3);return`https://www.google.com/calendar/render?${new URLSearchParams({action:"TEMPLATE",text:e,dates:`${p(t)}/${p(c)}`,details:n,location:a}).toString()}`}export{N as C,D as M,y as a,P as g,C as i,M as p};
