function dashboardLabelSize(element, compact = 12) {
  const width = element.clientWidth;
  if (!element.closest(".chart-fullscreen-panel")) return plotLabelSize(width, compact);
  if (width < 520) return 16;
  if (width < 960) return 20;
  return width < 1500 ? 24 : 28;
}

// Canvas tools shared by the dashboard charts.
class Plot {
  constructor(id) {
    this.el=$(id);
    this.canvas=document.createElement("canvas");
    this.tip=document.createElement("div"); this.tip.className="plot-tip"; this.tip.hidden=true;
    this.el.append(this.canvas,this.tip);
    this.g=this.canvas.getContext("2d");
    this.canvas.onpointerleave=()=>this.tip.hidden=true;
    this.canvas.addEventListener("pointermove",e=>{
      if(this.drag) return;
      const p=this.pick(e);
      this.tip.hidden=!p;
      if(!p)return;
      this.tip.textContent=p.info;
      this.tip.style.left=Math.max(2,Math.min(this.w-this.tip.offsetWidth-2,e.offsetX+13))+"px";
      this.tip.style.top=Math.max(0,Math.min(this.h-this.tip.offsetHeight,e.offsetY+12))+"px";
    });
    this.resize();
  }
  pick(e) {
    let best,dist=Infinity;
    for(const p of this.points||[]){
      const d=Math.hypot(e.offsetX-p.x,e.offsetY-p.y);
      if(d<Math.max(10,p.r)&&d<dist){dist=d;best=p}
    }
    return best;
  }
  resize() {
    this.tip.hidden=true;
    this.fullscreen = !!this.el.closest(".chart-fullscreen-panel");
    this.w=this.el.clientWidth; this.h=this.el.clientHeight;
    this.canvas.width=this.w*2; this.canvas.height=this.h*2; this.g.scale(2,2);
    this.draw?.();
  }
  getDataURL(){
    const c=document.createElement("canvas");
    c.width=this.canvas.width;c.height=this.canvas.height;
    const g=c.getContext("2d");
    g.fillStyle=panelColor();g.fillRect(0,0,c.width,c.height);
    g.drawImage(this.canvas,0,0);return c.toDataURL();
  }
  clear(){this.points=[];this.g.clearRect(0,0,this.w,this.h)}
  text(s,x,y,size=11,color=ink(),align="center",weight=500) {
    const g=this.g;
    g.font=weight+" "+size+'px "Segoe UI","Microsoft YaHei",sans-serif';
    g.fillStyle=color;g.textAlign=align;g.textBaseline="middle";g.fillText(s,x,y);
  }
  line(a,b,color=gridColor(),width=1){
    const g=this.g;g.beginPath();g.moveTo(a.x,a.y);g.lineTo(b.x,b.y);
    g.lineWidth=width;g.strokeStyle=color;g.stroke();
  }
  dot(p,r,color,edge,width=1) {
    const g=this.g;g.beginPath();g.arc(p.x,p.y,r,0,2*Math.PI);
    g.fillStyle=color;g.fill();
    if(edge){g.lineWidth=width;g.strokeStyle=edge;g.stroke()}
  }
}
// Shared 0–100 gradient for the heatmap and the risk surface.
const RiskScale=(()=>{
  const stops=["#216596","#25bace","#65dfba","#f5bb76","#f26686"];
  const channels=stops.map(hex=>hex.match(/\w\w/g).map(v=>parseInt(v,16)));
  function rgb(value){
    const u=Cohort.clamp(value,0,100)/25,i=Math.min(3,Math.floor(u));
    return channels[i].map((c,k)=>Math.round(c+(channels[i+1][k]-c)*(u-i)));
  }
  function text(rgb){
    const [r,g,b]=rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
    return .2126*r+.7152*g+.0722*b>.19?"#061829":"#fff";
  }
  return {stops,rgb,text,color:value=>"rgb("+rgb(value).join(",")+")"};
})();
