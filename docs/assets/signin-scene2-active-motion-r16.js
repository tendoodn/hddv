/* AutoTax /signin: explicit, compositor-friendly animation for 3 scene-02
   objects. The previous CSS depended on prefers-reduced-motion and current
   scene classes and could silently resolve to animation:none. No changes to
   the monitor, tablet, oval, layout, or other scenes. */
(() => {
  'use strict';
  const root=document.documentElement;
  if(!root.classList.contains('at-signin-page'))return;
  if(new URLSearchParams(location.search).get('motion')==='off')return;
  const desktop=matchMedia('(min-width:820px)');
  const elements=[
    {selector:'#story-reel #trang-chu .float-card-one',duration:1450,delay:-350,
      frames:[
        {offset:0,translate:'0px 0px',rotate:'0deg'},
        {offset:.25,translate:'-5px -13px',rotate:'-2deg'},
        {offset:.52,translate:'5px 10px',rotate:'2deg'},
        {offset:.75,translate:'-3px -6px',rotate:'-1.2deg'},
        {offset:1,translate:'0px 0px',rotate:'0deg'}]},
    {selector:'#story-reel #trang-chu .float-card-two',duration:1700,delay:-790,
      frames:[
        {offset:0,translate:'0px 0px',rotate:'0deg'},
        {offset:.25,translate:'6px 12px',rotate:'1.5deg'},
        {offset:.55,translate:'-5px -13px',rotate:'-1.9deg'},
        {offset:.8,translate:'3px 5px',rotate:'1deg'},
        {offset:1,translate:'0px 0px',rotate:'0deg'}]},
    {selector:'#story-reel #trang-chu .phone-mock',duration:1300,delay:-610,
      frames:[
        {offset:0,translate:'0px 0px',rotate:'0deg'},
        {offset:.25,translate:'-5px -11px',rotate:'-2.6deg'},
        {offset:.5,translate:'5px 10px',rotate:'2.8deg'},
        {offset:.75,translate:'-3px -6px',rotate:'-1.4deg'},
        {offset:1,translate:'0px 0px',rotate:'0deg'}]}
  ];
  let animations=[];
  function stop(){
    for(const entry of animations){
      entry.animation.cancel();
      entry.element.style.removeProperty('animation');
    }
    animations=[];
    delete root.dataset.atStory2Motion;
  }
  function update(){
    if(!desktop.matches){stop();return;}
    if(animations.length)return;
    for(const item of elements){
      const element=document.querySelector(item.selector);
      if(!element||typeof element.animate!=='function')continue;
      // Disable older CSS animation on exactly these three elements, or
      // separate animations can compete for the same translate/rotate values.
      element.style.setProperty('animation','none','important');
      const animation=element.animate(item.frames,{
        duration:item.duration,
        delay:item.delay,
        iterations:Infinity,
        easing:'ease-in-out',
        fill:'both'
      });
      if(document.hidden)animation.pause();
      animations.push({element,animation});
    }
    root.dataset.atStory2Motion=String(animations.length);
  }
  desktop.addEventListener?.('change',update);
  document.addEventListener('visibilitychange',()=>{
    animations.forEach(({animation})=>document.hidden?animation.pause():animation.play());
  });
  update();
})();