(() => {
 'use strict';
 function decorate(card){
  const score=card.querySelector('.rating-block');
  if(score){const val=parseFloat(score.textContent.replace(',','.'));if(val<4.5)score.classList.add(val<4?'at21-low':'at21-good')}
  const node=card.querySelector('.hotel-card-name');
  if(node&&node.textContent.length>12&&node.textContent.toUpperCase()===node.textContent){
   const label=node.textContent.toLocaleLowerCase().replace(/(^|[\s\-(/])([\p{L}])/gu,(_,p,x)=>p+x.toLocaleUpperCase()).replace(/\b(Ex|By|And|Of|The)\b/g,(a,i)=>i?a.toLowerCase():a).replace(/\b(Vip|Spa|Uai|Rixos|Xperience|Tui|Pcr)\b/g,w=>w.length<=3?w.toUpperCase():w);
   node.textContent=label;
  }
 }
 const area=document.getElementById('cards');
 if(area){[...area.children].forEach(decorate);new MutationObserver(events=>events.forEach(e=>e.addedNodes.forEach(n=>{if(n.nodeType===1&&n.matches('article.hotel-card'))decorate(n)}))).observe(area,{childList:true})}
})();
