/* One native scroll loop, no competing CSS animations. */
(()=>{'use strict';const entries=new Map();let frame=0,last=0;
function tick(now){frame=0;const delta=last?Math.min(80,Math.max(0,now-last)):0;last=now;let running=false;
 for(const [clip,state] of entries){if(!clip.isConnected){entries.delete(clip);continue;}const max=Math.max(0,clip.scrollWidth-clip.clientWidth);if(!clip.clientWidth||max<=1){clip.scrollLeft=0;state.pos=0;state.dir=1;continue;}running=true;
 if(state.max!==max){state.max=max;state.pos=0;state.dir=1;state.until=now+500;}
 if(now>=state.until){state.pos=Math.max(0,Math.min(max,state.pos+delta*.026*state.dir));if(state.pos===0||state.pos===max){state.dir*=-1;state.until=now+700;}clip.scrollLeft=Math.round(state.pos);}}
 if(running&&!document.hidden)frame=requestAnimationFrame(tick);else last=0;
}
function wake(){if(!frame&&!document.hidden){last=0;frame=requestAnimationFrame(tick);}}
const resize=typeof ResizeObserver==='function'?new ResizeObserver(wake):null;
function attach(clip){if(!clip)return;const label=clip.textContent;let state=entries.get(clip);if(!state){state={label,pos:0,dir:1,max:-1,until:0};entries.set(clip,state);resize?.observe(clip);}else if(state.label!==label){state.label=label;state.max=-1;}wake();}
function detach(clip){resize?.unobserve(clip);entries.delete(clip);}
window.addEventListener('resize',wake,{passive:true});document.addEventListener('visibilitychange',()=>{if(document.hidden){if(frame)cancelAnimationFrame(frame);frame=0;last=0;}else wake();});document.fonts?.ready?.then(wake);
globalThis.AutoTaxMstMarquee=Object.freeze({attach,detach,wake});})();
