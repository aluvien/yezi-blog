// The parser can encounter the feed before React hydrates it. Release cards
// individually as they approach the viewport, including a restored scroll position.
export const homeFontBootstrap = `(function(){
  if(location.pathname!=="/"||!window.IntersectionObserver)return;
  var s=document.createElement("style"),p=new Map(),c=".classic-home-feed > ";
  function set(x){s.textContent=x?x+"{--font-copy:'Kaiti SC',STKaiti,serif;--font-readable:ui-serif,Georgia,'Times New Roman','Songti SC',serif;font-family:var(--font-readable)}":""}
  var o=new IntersectionObserver(function(entries){
    entries.forEach(function(e){
      if(e.isIntersecting&&e.boundingClientRect.height){p.delete(e.target);o.unobserve(e.target)}
    });
    set(Array.from(p.values()).join(","));
  },{rootMargin:"120px 0px"});
  s.id="home-font-start";
  s.media="screen";
  set(c+":not(:first-child)");
  document.head.append(s);
  document.addEventListener("DOMContentLoaded",function(){
    if(s.textContent)document.querySelectorAll(c+"*").forEach(function(el,i){
      if(i){p.set(el,c+":nth-child("+(i+1)+")");o.observe(el)}
    });
  });
  function clear(){o.disconnect();p.clear();set("")}
  window.addEventListener("load",clear,{once:true});
  setTimeout(clear,3000);
})();`.replace(/\n\s*/g, "");
