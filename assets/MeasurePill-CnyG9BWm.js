import{k as a,r as c,j as e,X as x}from"./main-8O6WzhoG.js";import{B as m,R as j}from"./session-CS4GJbNV.js";import{C as k}from"./check-CCmoM9Lb.js";/**
 * @license lucide-react v0.487.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const y=[["path",{d:"M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",key:"1lielz"}],["path",{d:"M12 7v6",key:"lw1j43"}],["path",{d:"M9 10h6",key:"9gxzsh"}]],b=a("message-square-plus",y);/**
 * @license lucide-react v0.487.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const v=[["path",{d:"M5 12h14",key:"1ays0h"}]],_=a("minus",v);/**
 * @license lucide-react v0.487.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const M=[["path",{d:"M3 6h18",key:"d0wm0j"}],["path",{d:"M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6",key:"4alrt4"}],["path",{d:"M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2",key:"v07s0e"}],["line",{x1:"10",x2:"10",y1:"11",y2:"17",key:"1uufr5"}],["line",{x1:"14",x2:"14",y1:"11",y2:"17",key:"xtxkd"}]],z=a("trash-2",M);function S({measure:s,flag:t,onToggleBookmark:n,onRemoveBookmark:u,onLoop:d,onClose:p}){const[h,i]=c.useState(!1),[r,l]=c.useState("");return e.jsxs("div",{className:"vu-measure-pill",role:"region","aria-label":`Measure ${s} actions`,children:[e.jsxs("span",{className:"vu-measure-pill-label",children:["m. ",s]}),h?e.jsxs("form",{className:"vu-measure-note-form",onSubmit:o=>{o.preventDefault(),n(s,r.trim()),i(!1)},children:[e.jsx("input",{type:"text",maxLength:60,autoFocus:!0,placeholder:`Note for m. ${s}…`,value:r,onChange:o=>l(o.target.value)}),e.jsx("button",{type:"submit","aria-label":"Save note",children:e.jsx(k,{size:14})})]}):e.jsxs(e.Fragment,{children:[t?.note&&e.jsxs("span",{className:"vu-measure-pill-note",children:["“",t.note,"”"]}),e.jsxs("button",{type:"button","aria-pressed":!!t,onClick:()=>n(s,t?.note),children:[e.jsx(m,{size:14,fill:t?"currentColor":"none"}),e.jsx("span",{children:t?"Bookmarked":"Bookmark"})]}),e.jsxs("button",{type:"button",onClick:()=>{l(t?.note??""),i(!0)},children:[e.jsx(b,{size:14}),e.jsx("span",{children:t?.note?"Edit note":"Add note"})]}),e.jsx("button",{type:"button",onClick:()=>d(s),title:"Loop this measure","aria-label":`Loop measure ${s}`,children:e.jsx(j,{size:14})}),t&&e.jsx("button",{type:"button","aria-label":"Remove bookmark",onClick:()=>u(s),children:e.jsx(z,{size:14})})]}),e.jsx("button",{type:"button",className:"vu-measure-pill-close","aria-label":"Dismiss",onClick:p,children:e.jsx(x,{size:14})})]})}export{_ as M,S as a};
