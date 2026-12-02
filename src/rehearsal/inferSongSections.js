// Score-derived structure estimates. No network calls or fixed pop-form template.
export function inferSongSections(chart, explicit = []) {
  const count = chart.times.length - 1;
  if (count < 1) return [];
  const marks = new Map(explicit.filter(([m,label])=>Number.isInteger(m)&&m>=1&&m<=count&&label.trim()));
  const semantic = /^(?:intro(?:duction)?|opening|opener|verse|pre[- ]?chorus|chorus|refrain|bridge|interlude|instrumental|breakdown|break|outro|closing|closer|coda|tag|ending|hook|post[- ]?chorus)\b/i;
  if(count<8 || [...marks.values()].filter(label=>semantic.test(label)).length>=2)
    return [...new Map([[1,'Opening'],...marks])].sort((a,b)=>a[0]-b[0]);
  const words=value=>(String(value||'').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').match(/[a-z]+(?:'[a-z]+)?/g)||[])
    .filter(w=>!/^(?:[aeiouhm]+|doo+|duh?|dum|dm|da+h?|deh|dat|det|ba+h?|buh|wa+h?|la+h?|na+h?|sha+h?|oh+|yeah|hey|dmm|boom|sh|ts|ka|tss)$/.test(w));
  const parts=chart.parts.filter(p=>!/percussion|beatbox/i.test(p));
  const lyricCount=p=>Object.values(chart.lyrics[p]||{}).reduce((n,line)=>n+words(line).length,0);
  const leads=parts.filter(p=>/\b(solo|lead|melody)\b/i.test(p));
  const lead=(leads.length?leads:parts).sort((a,b)=>lyricCount(b)-lyricCount(a))[0];
  const byPart=Object.fromEntries(parts.map(p=>[p,Array.from({length:count},()=>[])]));
  for(const p of parts)for(const n of chart.notes[p]||[])if(n[0]>=1&&n[0]<=count)byPart[p][n[0]-1].push(n);
  const profiles=Array.from({length:count},(_,i)=>{
    const ns=(byPart[lead]?.[i]||[]).slice().sort((a,b)=>a[1]-b[1]||b[3]-a[3]);
    return {lyric:words(chart.lyrics[lead]?.[i+1]),melody:ns.filter((n,j)=>!j||n[1]!==ns[j-1][1]).map(n=>[Math.round(n[1]*4),Math.round(n[2]*4),n[3]]),
      active:ns.length>0,ensemble:parts.filter(p=>byPart[p][i].length).length/Math.max(1,parts.length),
      density:parts.reduce((s,p)=>s+byPart[p][i].length,0)/Math.max(1,parts.length)};
  });
  const avg=(a,b,key)=>profiles.slice(a,b).reduce((s,p)=>s+Number(p[key]),0)/Math.max(1,b-a);
  const tokens=(a,b)=>profiles.slice(a,b).flatMap(p=>p.lyric);
  const similarity=(a,b)=>{if(!a.length||!b.length)return 0;let same=0;for(let i=0;i<Math.min(a.length,b.length);i++)if(a[i]===b[i])same++;return same/Math.max(a.length,b.length);};
  // Precompute measure similarity once, to keep long scores responsive.
  const matrix=Array.from({length:count},()=>new Float32Array(count));
  const lyricMatrix=Array.from({length:count},()=>new Float32Array(count));
  for(let a=0;a<count;a++)for(let b=a+1;b<count;b++){
    const x=profiles[a],y=profiles[b];
    matrix[a][b]=matrix[b][a]=.45*similarity(x.melody.map(n=>n[0]+':'+n[1]),y.melody.map(n=>n[0]+':'+n[1]))+.55*similarity(x.melody.map(n=>n[2]),y.melody.map(n=>n[2]));
    lyricMatrix[a][b]=lyricMatrix[b][a]=similarity(x.lyric,y.lyric);
  }
  const phraseMatch=(a,b,len)=>{let sum=0,active=0;for(let k=0;k<len;k++){if(!profiles[a+k].active&&!profiles[b+k].active)continue;active++;sum+=matrix[a+k][b+k];}return active>=Math.max(2,Math.ceil(len*.45))?sum/active:0;};
  const matchingBar=(a,b)=>lyricMatrix[a][b]>=.5&&matrix[a][b]>=.55;
  const candidates=[];
  // Start/end at matching lyrical bars rather than drifting into a different verse.
  for(let a=0;a<=count-4;a++)for(let b=a+4;b<=count-4;b++){
    if(!matchingBar(a,b))continue;
    if(a>0&&b>0&&matchingBar(a-1,b-1))continue;
    const limit=Math.min(16,b-a,count-b);
    let best;
    for(let len=4;len<=limit;len++){
      if(!matchingBar(a+len-1,b+len-1))continue;
      const w1=tokens(a,a+len),w2=tokens(b,b+len);
      if(Math.min(w1.length,w2.length)<5||new Set(w1).size<3)continue;
      const lyr=similarity(w1,w2),mel=phraseMatch(a,b,len);
      if(lyr<.72||mel<.62)continue;
      const score=len*(.55*lyr+.45*mel)+Math.min(2,(b-a-len)/8);
      if(!best||score>best.score)best={a,b,len,score};
    }
    if(best)candidates.push(best);
  }
  candidates.sort((a,b)=>b.score-a.score||a.a-b.a);
  const result=new Map();
  const add=(i,label)=>{if(i>=0&&i<count&&!result.has(i))result.set(i,label);};
  const chorus=candidates[0];
  const firstLead=profiles.findIndex(p=>p.lyric.length>0);
  if(chorus){
    const starts=[chorus.a,chorus.b],len=chorus.len;
    for(let i=0;i<=count-len;i++){
      if(starts.some(s=>Math.abs(s-i)<len)||!matchingBar(chorus.a,i)||!matchingBar(chorus.a+len-1,i+len-1))continue;
      if(similarity(tokens(chorus.a,chorus.a+len),tokens(i,i+len))>=.72&&phraseMatch(chorus.a,i,len)>=.62)starts.push(i);
    }
    starts.sort((a,b)=>a-b);
    starts.forEach(i=>add(i,'Chorus'));
    const before=starts[0];
    if(before>0){
      if(firstLead>=3&&firstLead<before-2){add(0,'Opening');add(firstLead,'Verse');}
      else add(0,'Verse');
    }
    const verseStart=firstLead>=0&&firstLead<before?firstLead:0;
    for(let i=0;i<starts.length-1;i++){
      const a=starts[i]+len,b=starts[i+1],gap=b-a;
      if(gap<3)continue;
      const compared=Math.min(gap,before-verseStart,12);
      const verseLike=compared>=3&&phraseMatch(verseStart,a,compared)>=.62;
      if(tokens(a,b).length<3)add(a,'Interlude');
      else if(i===0||verseLike)add(a,'Verse');
      else add(a,'Bridge');
    }
    const tail=starts.at(-1)+len;
    if(count-tail>=3)add(tail,tokens(tail,count).length<4||avg(tail,count,'active')<.5||count-tail<=4?'Closing':'Final section');
  }else{
    add(0,'Opening');
    if(firstLead>=3&&firstLead<=count-4)add(firstLead,'Verse');
    else if(firstLead>=0)result.set(0,'Verse');
    const changes=[];
    for(let i=4;i<=count-4;i++){
      const ensemble=Math.abs(avg(i-4,i,'ensemble')-avg(i,i+4,'ensemble'));
      const density=Math.abs(Math.log1p(avg(i-4,i,'density'))-Math.log1p(avg(i,i+4,'density')));
      const leadChange=Math.abs(avg(i-4,i,'active')-avg(i,i+4,'active'));
      const score=ensemble+Math.min(.65,density)*.6+leadChange*.35+(chart.tempos.some(([m])=>m===i+1)?.35:0);
      if(score>=.65)changes.push({i,score});
    }
    changes.sort((a,b)=>b.score-a.score);
    for(const {i} of changes){
      if(result.size>=Math.min(10,Math.ceil(count/8)))break;
      if([...result.keys()].every(k=>Math.abs(k-i)>=6)&&count-i>=4)add(i,'Section');
    }
    const lastLyric=profiles.findLastIndex(p=>p.lyric.length>0);
    if(lastLyric>=0&&count-lastLyric-1>=4&&[...result.keys()].every(k=>Math.abs(k-lastLyric-1)>=3))add(lastLyric+1,'Closing');
  }
  if(!result.has(0))add(0,'Opening');
  for(const [measure] of marks){
    const at=measure-1;
    for(const i of [...result.keys()])if(i!==0&&Math.abs(i-at)<=2)result.delete(i);
  }
  for(const [measure,label] of marks)result.set(measure-1,label);
  return [...result].sort((a,b)=>a[0]-b[0]).map(([i,label])=>[i+1,label]);
}
