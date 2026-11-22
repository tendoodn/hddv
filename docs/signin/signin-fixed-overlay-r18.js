/* AutoTax R18 clean — overlay controls within the existing R17 form viewport.
 * Intentionally does not change the stage's dimensions, paper geometry, opacity,
 * background, scene scrolling, or any section outside #webLoginDialog. */
(() => {
  'use strict';
  const ids=['webLoginForm','webSignupDialog','webForgotDialog',
    'webResetSentDialog','webNewPasswordDialog'];
  const titles={
    webLoginForm:'Chào mừng quay lại!',
    webSignupDialog:'Đăng ký',
    webForgotDialog:'Quên mật khẩu',
    webResetSentDialog:'Kiểm tra email của bạn',
    webNewPasswordDialog:'Đặt mật khẩu mới'
  };
  function init(){
    const stage=document.getElementById('atAuthSwipeViewport');
    const paper=document.getElementById('webLoginDialog');
    const signup=document.getElementById('webSignupDialog');
    const signupTitle=document.getElementById('webSignupTitle');
    const signupBack=signup?.querySelector('.web-dialog-head [data-auth-back]');
    if(!stage||!paper||!signupTitle||!signupBack||stage.querySelector('.at-r18-controls'))return;
    const overlay=document.createElement('div');
    overlay.className='at-r18-controls';
    const heading=document.createElement('h2');
    heading.className='at-r18-title';
    heading.id='atR18SharedTitle';
    heading.setAttribute('aria-live','polite');
    const surface=document.createElement('span');
    surface.className='at-r18-title-surface';
    const dust=document.createElement('span');
    dust.className='at-r18-title-dust';
    dust.setAttribute('aria-hidden','true');
    heading.append(surface,dust);
    const back=document.createElement('button');
    back.type='button';
    back.className='at-r18-back';
    back.textContent='←';
    back.setAttribute('aria-label','Quay lại đăng nhập');
    back.addEventListener('click',()=>signupBack.click());
    overlay.append(heading,back);
    stage.appendChild(overlay);
    paper.dataset.atAuthOverlayR18='true';

    let titleToken=0,timeout=null,activeAnimations=[];
    let current=ids.find(id=>!document.getElementById(id)?.hidden)||ids[0];
    surface.textContent=titles[current];
    back.hidden=current==='webLoginForm';
    function clearTitleMotion(){
      ++titleToken;
      if(timeout!==null)clearTimeout(timeout);
      timeout=null;
      activeAnimations.forEach(a=>a.cancel());
      activeAnimations=[];
      dust.replaceChildren();
    }
    function alignToSignup(){
      if(stage.dataset.atAuthSwiping==='true')return;
      const screens=ids.map(id=>document.getElementById(id));
      const saved=screens.map(screen=>screen.hidden);
      try{
        screens.forEach(screen=>{screen.hidden=screen!==signup;});
        // Read actual signup coordinates without changing card/paper dimensions.
        const stageRect=stage.getBoundingClientRect();
        const titleRect=signupTitle.getBoundingClientRect();
        const backRect=signupBack.getBoundingClientRect();
        const titleStyle=getComputedStyle(signupTitle);
        const backStyle=getComputedStyle(signupBack);
        const setPx=(name,v)=>overlay.style.setProperty(name,Math.max(0,v)+'px');
        setPx('--at-r18-title-x',titleRect.left-stageRect.left);
        setPx('--at-r18-title-y',titleRect.top-stageRect.top);
        setPx('--at-r18-back-x',backRect.left-stageRect.left);
        setPx('--at-r18-back-y',backRect.top-stageRect.top);
        setPx('--at-r18-back-w',backRect.width);
        setPx('--at-r18-back-h',backRect.height);
        heading.style.fontFamily=titleStyle.fontFamily;
        heading.style.fontWeight=titleStyle.fontWeight;
        heading.style.lineHeight=titleStyle.lineHeight;
        heading.style.letterSpacing=titleStyle.letterSpacing;
        heading.style.setProperty('font-size',(parseFloat(titleStyle.fontSize)*1.05)+'px','important');
        heading.style.color=titleStyle.color;
        back.style.border=backStyle.border;
        back.style.borderRadius=backStyle.borderRadius;
        back.style.background=backStyle.background;
        back.style.color=backStyle.color;
        back.style.fontSize=(parseFloat(backStyle.fontSize)*1.05)+'px';
      }finally{
        screens.forEach((screen,i)=>{screen.hidden=saved[i];});
      }
    }
    function setScreen(id,animated=true){
      if(!(id in titles))return;
      const next=titles[id],old=titles[current];
      const changed=id!==current;
      clearTitleMotion();
      current=id;
      back.hidden=id==='webLoginForm';
      heading.setAttribute('aria-label',next);
      if(!changed||!animated||typeof surface.animate!=='function'){
        surface.textContent=next;
        return;
      }
      const token=titleToken;
      surface.replaceChildren();
      const chars=Array.from(old);
      chars.forEach((letter,i)=>{
        const span=document.createElement('span');
        span.className='at-r18-title-glyph';
        span.textContent=letter;
        surface.appendChild(span);
        if(letter===' ')return;
        activeAnimations.push(span.animate([
          {opacity:1,filter:'blur(0px)',transform:'translate3d(0,0,0)'},
          {opacity:0,filter:'blur(3px)',transform:`translate3d(${i%2?6:-6}px,-9px,0) scale(.8)`}
        ],{duration:225,delay:(i%5)*5,easing:'ease-out',fill:'forwards'}));
      });
      for(let i=0;i<12;i++){
        const particle=document.createElement('i');
        particle.className='at-r18-particle';
        particle.style.left=(8+(i*29)%84)+'%';
        particle.style.top=(20+(i*17)%55)+'%';
        dust.appendChild(particle);
        activeAnimations.push(particle.animate([
          {opacity:.65,transform:'translate3d(0,0,0)'},
          {opacity:0,transform:`translate3d(${i%2?12:-12}px,-${6+i%8}px,0)`}
        ],{duration:235,easing:'ease-out',fill:'forwards'}));
      }
      timeout=setTimeout(()=>{
        if(token!==titleToken)return;
        activeAnimations.forEach(a=>a.cancel());
        activeAnimations=[];
        dust.replaceChildren();
        surface.textContent=next;
        activeAnimations=[surface.animate([
          {opacity:0,filter:'blur(5px)'},
          {opacity:1,filter:'blur(0px)'}
        ],{duration:300,easing:'ease-out'})];
        timeout=null;
      },235);
    }
    window.AutoTaxAuthFixedHeader={setScreen,alignToSignup};
    // R17 has already installed its height viewport; align after its first RAF.
    requestAnimationFrame(()=>requestAnimationFrame(alignToSignup));
    window.addEventListener('resize',()=>{
      requestAnimationFrame(alignToSignup);
    },{passive:true});
    document.fonts?.ready?.then(alignToSignup).catch(()=>{});
  }
  if(document.readyState==='loading')
    document.addEventListener('DOMContentLoaded',init,{once:true});
  else init();
})();