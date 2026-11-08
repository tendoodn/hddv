// AutoTax CAPTCHA SVG recognizer.
// Handles the current GDT svg-captcha format and tolerates harmless SVG attribute/path variations.
(() => {
  const attr=(tag,name)=>{
    const m=new RegExp('\\b'+name+'\\s*=\\s*(["\\\'])([\\s\\S]*?)\\1','i').exec(tag);
    return m?.[2]||'';
  };
  function parseSvgCaptcha(svg) {
    const glyphs = [];
    for (const [tag] of String(svg||'').matchAll(/<path\b[^>]*>/gi)) {
      const fill=(attr(tag,'fill')||'').trim().toLowerCase();
      const style=(attr(tag,'style')||'').replace(/\s+/g,'').toLowerCase();
      const opacity=Number(attr(tag,'opacity')||'1');
      if(fill==='none'||/fill:none(?:;|$)/.test(style)||opacity===0) continue;
      const d=attr(tag,'d'); if(!d) continue;
      const g=normalizePath(d);
      if(g.pts.length>=4&&Number.isFinite(g.cx)&&g.aspect>0.06&&g.aspect<2.8)glyphs.push(g);
    }
    return glyphs.sort((a,b)=>a.cx-b.cx);
  }
  function normalizePath(d) {
    const cmds=(String(d).match(/[A-Za-z]/g)||[]).join('');
    const nums=(String(d).match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi)||[]).map(Number).filter(Number.isFinite);
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
    for(let i=0;i+1<nums.length;i+=2){x0=Math.min(x0,nums[i]);x1=Math.max(x1,nums[i]);y0=Math.min(y0,nums[i+1]);y1=Math.max(y1,nums[i+1]);}
    if(!Number.isFinite(x0)||!Number.isFinite(y0))return {cmds,pts:[],pairs:[],cx:Infinity,aspect:0};
    const size=y1-y0||1,pts=nums.map((v,i)=>(i%2?(v-y0):(v-x0))/size),pairs=[];
    for(let i=0;i+1<pts.length;i+=2)pairs.push([pts[i],pts[i+1]]);
    return {cmds,pts,pairs,cx:(x0+x1)/2,aspect:(x1-x0)/size};
  }
  function resamplePairs(pairs,count=48){
    if(!pairs?.length)return [];
    if(pairs.length===1)return Array.from({length:count},()=>pairs[0]);
    const out=[];
    for(let i=0;i<count;i++){const pos=i*(pairs.length-1)/(count-1),lo=Math.floor(pos),hi=Math.min(pairs.length-1,lo+1),t=pos-lo;
      out.push([pairs[lo][0]*(1-t)+pairs[hi][0]*t,pairs[lo][1]*(1-t)+pairs[hi][1]*t]);}
    return out;
  }
  const pointDistance=(a,b)=>Math.abs(a[0]-b[0])+Math.abs(a[1]-b[1]);
  function orderedDistance(a,b){const n=Math.min(a.length,b.length);if(!n)return Infinity;let sum=0;for(let i=0;i<n;i++)sum+=pointDistance(a[i],b[i]);return sum/(n*2)}
  function chamferDistance(a,b){
    if(!a.length||!b.length)return Infinity;
    const oneWay=(from,to)=>{let sum=0;for(const p of from){let best=Infinity;for(const q of to)best=Math.min(best,pointDistance(p,q));sum+=best}return sum/from.length};
    return (oneWay(a,b)+oneWay(b,a))/4;
  }
  function commandPenalty(a,b){
    const hist=s=>{const h={};for(const c of String(s||'').toUpperCase())h[c]=(h[c]||0)+1;return h};
    const x=hist(a),y=hist(b),keys=new Set([...Object.keys(x),...Object.keys(y)]);let delta=0,total=0;
    for(const k of keys){delta+=Math.abs((x[k]||0)-(y[k]||0));total+=Math.max(x[k]||0,y[k]||0)}
    return total?delta/total:0;
  }
  function pairsFromTemplate(t){const a=t?.pts||[],pairs=[];for(let i=0;i+1<a.length;i+=2)pairs.push([a[i],a[i+1]]);return pairs}
  function glyphDistance(g,t){
    const gp=resamplePairs(g.pairs||pairsFromTemplate(g),48),tp=resamplePairs(t.pairs||pairsFromTemplate(t),48);
    if(gp.length&&tp.length){
      const shape=Math.min(orderedDistance(gp,tp),orderedDistance(gp,tp.slice().reverse()),chamferDistance(gp,tp));
      const aspect=Math.abs((g.aspect||0)-(t.aspect||0)),cmd=commandPenalty(g.cmds,t.cmds);
      let exact=Infinity;
      if(g.cmds===t.cmds&&g.pts.length===t.pts.length){let sum=0;for(let i=0;i<g.pts.length;i++)sum+=Math.abs(g.pts[i]-t.pts[i]);exact=sum/Math.max(1,g.pts.length)}
      return Math.min(exact,0.66*shape+0.24*aspect+0.10*cmd);
    }
    return 1+Math.abs((g.aspect||0)-(t.aspect||0));
  }
  function matchSvgGlyphs(glyphs,templates,{charset}={}){
    const pool=charset?templates.filter(t=>charset.includes(t.ch)):templates;
    const chars=glyphs.map(g=>{let best={ch:'',distance:Infinity},second=Infinity;for(const t of pool){const distance=glyphDistance(g,t);if(distance<best.distance){second=best.distance;best={ch:t.ch,distance}}else if(distance<second)second=distance}return {...best,margin:Number.isFinite(second)?second-best.distance:1}});
    const worst=Math.max(0,...chars.map(c=>c.distance)),minMargin=Math.min(1,...chars.map(c=>c.margin));
    const confidence=Math.max(0,Math.min(100,Math.round(100-worst*1350+Math.min(4,minMargin*95))));
    return {text:chars.map(c=>c.ch).join(''),confidence,chars};
  }
  const solve=(svg)=>{const glyphs=parseSvgCaptcha(svg);if(glyphs.length<4||glyphs.length>8)return {text:'',confidence:0,chars:[]};return matchSvgGlyphs(glyphs,self.SVG_CAPTCHA_TEMPLATES||[])};
  self.SvgCaptcha={parseSvgCaptcha,matchSvgGlyphs,solve};
})();
