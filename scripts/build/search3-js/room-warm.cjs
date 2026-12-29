'use strict';
// Emitted into the LIVE results controller only. This loads presentation
// code, never a hotel profile, quote, flight, or contact action.
function prepareRooms(root,load){
 let started=false,queued=false;
 return function schedule(cards){
  if(started||queued||root.document.hidden)return;
  const connection=root.navigator?.connection;
  if(connection?.saveData||['slow-2g','2g'].includes(connection?.effectiveType))return;
  queued=true;
  // Let the first card and its cover start painting before using bandwidth.
  root.requestAnimationFrame(()=>root.requestAnimationFrame(()=>{
   queued=false;
   if(root.document.hidden||!cards.isConnected||!cards.querySelector('.hotel-card'))return;
   started=true;
   // The existing loader shares a pending click and allows explicit retries.
   load().catch(()=>{});
  }));
 };
}

function addRoomWarmup(source,replaceOnce){
 const slot='const hotelDetailsAsset=document.head.dataset.hotelDetailsSrc;';
 const cards='paintResultCards(cards,entries,sameCardScope||reuseFilteredCards);';
 source=replaceOnce(source,slot,slot+'const warmRooms=('+prepareRooms.toString()+')(window,()=>loadHotelDetails());');
 return replaceOnce(source,cards,cards+'if(items.length)warmRooms(cards);');
}
module.exports={prepareRooms,addRoomWarmup};
