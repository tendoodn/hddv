/* /signin scene 02 — gentle motion matched to the original mobile CSS.
 * Desktop reuses the same slow up/down rhythm for PDF, Team, phone and
 * rear tablet. Only translate animates: the phone retains its original 3D tilt.
 * Does not touch animation in any other scene. */
(() => {
 'use strict';
 const root=document.documentElement;
 if(!root.classList.contains('at-signin-page'))return;
 if(new URLSearchParams(location.search).get('motion')==='off')return;
 const desktop=matchMedia('(min-width:820px)');
 const objects=[
  {selector:'#story-reel #trang-chu .float-card-one',duration:5000,delay:-600,
   travel:[0,-4.5,0]},
  {selector:'#story-reel #trang-chu .float-card-two',duration:7000,delay:-1200,
   travel:[0,5,0]},
  {selector:'#story-reel #trang-chu .phone-mock',duration:6000,delay:-900,
   travel:[0,5,0]},
  {selector:'#story-reel #trang-chu .device-monitor',duration:7000,delay:-1800,
   travel:[0,-6,0]}
 ];
 let animations=[];
 function stop(){
  for(const {element,animation,cssAnimation} of animations){
   animation.cancel();
   if(cssAnimation===null)element.style.removeProperty('animation');
   else element.style.setProperty('animation',cssAnimation.value,cssAnimation.priority);
  }
  animations=[];
  delete root.dataset.atStory2Motion;
 }
 function update(){
  if(!desktop.matches){stop();return}
  if(animations.length)return;
  for(const item of objects){
   const element=document.querySelector(item.selector);
   if(!element||typeof element.animate!=='function')continue;
   const value=element.style.getPropertyValue('animation');
   const priority=element.style.getPropertyPriority('animation');
   const cssAnimation=value?{value,priority}:null;
   // Disable old CSS float on exactly the illustrated object to prevent
   // conflicting motion; keep transform/rotation, dimensions and layout.
   element.style.setProperty('animation','none','important');
   const frames=item.travel.map((y,index)=>({
    offset:index/(item.travel.length-1),
    translate:'0px '+y+'px'
   }));
   const animation=element.animate(frames,{
    duration:item.duration,
    delay:item.delay,
    iterations:Infinity,
    easing:'ease-in-out',
    fill:'both'
   });
   if(document.hidden)animation.pause();
   animations.push({element,animation,cssAnimation});
  }
  root.dataset.atStory2Motion=String(animations.length);
 }
 desktop.addEventListener?.('change',update);
 document.addEventListener('visibilitychange',()=>{
  for(const {animation} of animations)
   if(document.hidden)animation.pause();else animation.play();
 });
 update();
})();