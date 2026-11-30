import{k as o,r,j as e,X as g}from"./main-DbM7NkHE.js";import{M as P}from"./Rehearsal-DinKmYN8.js";import{P as $,B as L,R as w,T as D}from"./session-DLGDrhPB.js";import{C as E}from"./check-B2oPSR5E.js";/**
 * @license lucide-react v0.487.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const H=[["circle",{cx:"12",cy:"12",r:"10",key:"1mglay"}],["line",{x1:"22",x2:"18",y1:"12",y2:"12",key:"l9bcsi"}],["line",{x1:"6",x2:"2",y1:"12",y2:"12",key:"13hhkx"}],["line",{x1:"12",x2:"12",y1:"6",y2:"2",key:"10w3f3"}],["line",{x1:"12",x2:"12",y1:"22",y2:"18",key:"15g9kq"}]],q=o("crosshair",H);/**
 * @license lucide-react v0.487.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const B=[["path",{d:"m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21",key:"182aya"}],["path",{d:"M22 21H7",key:"t4ddhn"}],["path",{d:"m5 11 9 9",key:"1mo9qw"}]],G=o("eraser",B);/**
 * @license lucide-react v0.487.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const M=[["path",{d:"m9 11-6 6v3h9l3-3",key:"1a3l36"}],["path",{d:"m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4",key:"14a9rk"}]],Q=o("highlighter",M);/**
 * @license lucide-react v0.487.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const S=[["path",{d:"M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",key:"1lielz"}],["path",{d:"M12 7v6",key:"lw1j43"}],["path",{d:"M9 10h6",key:"9gxzsh"}]],O=o("message-square-plus",S);/**
 * @license lucide-react v0.487.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const R=[["path",{d:"M5 12h14",key:"1ays0h"}]],W=o("minus",R);/**
 * @license lucide-react v0.487.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const T=[["path",{d:"M12 20h9",key:"t2du7b"}],["path",{d:"M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z",key:"1ykcvy"}]],Y=o("pen-line",T);/**
 * @license lucide-react v0.487.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const A=[["path",{d:"M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z",key:"vktsd0"}],["circle",{cx:"7.5",cy:"7.5",r:".5",fill:"currentColor",key:"kqv944"}]],F=o("tag",A);/**
 * @license lucide-react v0.487.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const I=[["path",{d:"M9 14 4 9l5-5",key:"102s5s"}],["path",{d:"M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11",key:"f3b9sd"}]],Z=o("undo-2",I);function J({measure:t,flag:a,mdMark:n,isMoving:b=!1,directorMode:c=!1,pinningNote:d=!1,anchored:v=!1,anchorStyle:C,onStartPinNote:p,onJumpMeasure:h,onToggleBookmark:u,onRemoveBookmark:f,onSetMdMark:i,onRemoveMdMark:x,onLoop:N,onClose:_}){const[z,y]=r.useState(!1),[k,m]=r.useState(""),[j,l]=r.useState(!1);return e.jsxs("div",{className:v?"vu-measure-pill-wrap is-anchored":"vu-measure-pill-wrap",style:C,onClick:s=>s.stopPropagation(),onPointerDown:s=>s.stopPropagation(),onDoubleClick:s=>s.stopPropagation(),children:[e.jsxs("div",{className:"vu-measure-pill",role:"region","aria-label":`Measure ${t} actions`,children:[e.jsxs("span",{className:"vu-measure-pill-label",children:["m. ",t]}),z?e.jsxs("form",{className:"vu-measure-note-form",onSubmit:s=>{s.preventDefault(),u(t,k.trim()),y(!1)},children:[e.jsx("input",{type:"text",maxLength:60,autoFocus:!0,placeholder:`Note for m. ${t}…`,value:k,onChange:s=>m(s.target.value)}),e.jsx("button",{type:"submit","aria-label":"Save note",children:e.jsx(E,{size:14})})]}):e.jsxs(e.Fragment,{children:[a?.note&&e.jsxs("span",{className:"vu-measure-pill-note",children:["“",a.note,"”"]}),n&&e.jsxs("span",{className:"vu-measure-pill-md",children:[n.label,n.note?` · ${n.note}`:""]}),b&&h&&e.jsxs("button",{type:"button",onClick:()=>h(t),title:`Play from measure ${t}`,children:[e.jsx($,{size:13,fill:"currentColor"}),e.jsx("span",{children:"Play"})]}),e.jsxs("button",{type:"button","aria-pressed":!!a,onClick:()=>u(t,a?.note),children:[e.jsx(L,{size:14,fill:a?"currentColor":"none"}),e.jsx("span",{children:a?"Bookmarked":"Bookmark"})]}),e.jsxs("button",{type:"button",onClick:()=>{m(a?.note??""),y(!0),l(!1)},children:[e.jsx(O,{size:14}),e.jsx("span",{children:a?.note?"Edit note":"Note"})]}),p&&e.jsxs("button",{type:"button","aria-pressed":d,onClick:p,title:"Circle or spot a note in the score",children:[e.jsx(q,{size:14}),e.jsx("span",{children:d?"Tap note…":"Spot"})]}),c&&i&&e.jsxs("button",{type:"button","aria-expanded":j,"aria-pressed":!!n,onClick:()=>l(s=>!s),children:[e.jsx(F,{size:14}),e.jsx("span",{children:"Mark"})]}),e.jsx("button",{type:"button",onClick:()=>N(t),title:"Loop this measure","aria-label":`Loop measure ${t}`,children:e.jsx(w,{size:14})}),a&&e.jsx("button",{type:"button","aria-label":"Remove bookmark",onClick:()=>f(t),children:e.jsx(D,{size:14})})]}),e.jsx("button",{type:"button",className:"vu-measure-pill-close","aria-label":"Dismiss",onClick:_,children:e.jsx(g,{size:14})})]}),j&&c&&i&&e.jsx("div",{className:"vu-md-mark-drawer",role:"region","aria-label":"Add dynamic or expression mark",children:e.jsxs("div",{className:"vu-md-mark-grid",children:[P.map(s=>e.jsx("button",{type:"button","aria-pressed":n?.kind===s.kind,title:s.label,onClick:()=>{i(t,s.kind,s.short,n?.note),l(!1)},children:s.short},s.kind)),n&&x&&e.jsx("button",{type:"button",className:"is-clear",onClick:()=>{x(t),l(!1)},children:"Clear"})]})})]})}export{G as E,Q as H,W as M,Y as P,Z as U,J as a};
