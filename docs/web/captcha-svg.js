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
      const d=attr(tag,'d');
      if(!d) continue;
      const g=normalizePath(d);
      if(g.pts.length>=4&&Number.isFinite(g.cx))glyphs.push(g);
    }
    return glyphs.sort((a,b)=>a.cx-b.cx);
  }

  function normalizePath(d) {
    const cmds=(String(d).match(/[A-Za-z]/g)||[]).join('');
    const nums=(String(d).match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi)||[]).map(Number).filter(Number.isFinite);
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
    for(let i=0;i+1<nums.length;i+=2){
      x0=Math.min(x0,nums[i]);x1=Math.max(x1,nums[i]);
      y0=Math.min(y0,nums[i+1]);y1=Math.max(y1,nums[i+1]);
    }
    if(!Number.isFinite(x0)||!Number.isFinite(y0))return {cmds,pts:[],pairs:[],cx:Infinity,aspect:0};
    const size=y1-y0||1;
    const pts=nums.map((v,i)=>(i%2?(v-y0):(v-x0))/size);
    const pairs=[];
    for(let i=0;i+1<pts.length;i+=2)pairs.push([pts[i],pts[i+1]]);
    return {cmds,pts,pairs,cx:(x0+x1)/2,aspect:(x1-x0)/size};
  }

  function resamplePairs(pairs,count=48){
    if(!pairs?.length)return [];
    if(pairs.length===1)return Array.from({length:count},()=>pairs[0]);
    const out=[];
    for(let i=0;i<count;i++){
      const pos=i*(pairs.length-1)/(count-1),lo=Math.floor(pos),hi=Math.min(pairs.length-1,lo+1),t=pos-lo;
      out.push([
        pairs[lo][0]*(1-t)+pairs[hi][0]*t,
        pairs[lo][1]*(1-t)+pairs[hi][1]*t
      ]);
    }
    return out;
  }

  function glyphDistance(g,t){
    if(g.cmds===t.cmds&&g.pts.length===t.pts.length){
      let sum=0;
      for(let i=0;i<g.pts.length;i++)sum+=Math.abs(g.pts[i]-t.pts[i]);
      return sum/Math.max(1,g.pts.length);
    }
    const gp=resamplePairs(g.pairs||pairsFromTemplate(g),48);
    const tp=resamplePairs(t.pairs||pairsFromTemplate(t),48);
    if(gp.length&&tp.length){
      let sum=0;
      for(let i=0;i<Math.min(gp.length,tp.length);i++)
        sum+=Math.abs(gp[i][0]-tp[i][0])+Math.abs(gp[i][1]-tp[i][1]);
      const shape=sum/(Math.min(gp.length,tp.length)*2);
      const aspect=Math.abs((g.aspect||0)-(t.aspect||0));
      const cmdPenalty=Math.abs((g.cmds||'').length-(t.cmds||'').length)/Math.max(1,(g.cmds||'').length,(t.cmds||'').length);
      return 0.55*shape+0.30*aspect+0.15*cmdPenalty;
    }
    return 1+Math.abs((g.aspect||0)-(t.aspect||0));
  }
  function pairsFromTemplate(t){
    const a=t?.pts||[],pairs=[];
    for(let i=0;i+1<a.length;i+=2)pairs.push([a[i],a[i+1]]);
    return pairs;
  }

  function matchSvgGlyphs(glyphs,templates,{charset}={}){
    const pool=charset?templates.filter(t=>charset.includes(t.ch)):templates;
    const chars=glyphs.map(g=>{
      let best={ch:'',distance:Infinity},second=Infinity;
      for(const t of pool){
        const distance=glyphDistance(g,t);
        if(distance<best.distance){second=best.distance;best={ch:t.ch,distance};}
        else if(distance<second)second=distance;
      }
      return {...best,margin:Number.isFinite(second)?second-best.distance:1};
    });
    const worst=Math.max(0,...chars.map(c=>c.distance));
    const minMargin=Math.min(1,...chars.map(c=>c.margin));
    const confidence=Math.max(0,Math.min(100,Math.round(100-worst*1500+Math.min(3,minMargin*80))));
    return {text:chars.map(c=>c.ch).join(''),confidence,chars};
  }

  const solve=(svg)=>{
    const glyphs=parseSvgCaptcha(svg);
    if(!glyphs.length)return {text:'',confidence:0,chars:[]};
    return matchSvgGlyphs(glyphs,self.SVG_CAPTCHA_TEMPLATES||[]);
  };
  self.SvgCaptcha={parseSvgCaptcha,matchSvgGlyphs,solve};
})();