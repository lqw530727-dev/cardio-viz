document.addEventListener("DOMContentLoaded",()=>{
  document.querySelectorAll('.guide-toc a').forEach((link)=>link.addEventListener('click',(event)=>{
    const target=document.querySelector(link.getAttribute('href'));
    if(target){event.preventDefault();target.scrollIntoView({behavior:'smooth',block:'start'});history.replaceState(null,'',link.getAttribute('href'));}
  }));
});
