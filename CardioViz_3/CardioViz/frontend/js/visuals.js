// Canvas projection shared by the two spatial plots. Coordinates are normalized to [0,1].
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

class Spatial extends Plot {
  constructor(terrain,select) {
    super(terrain?"chart-terrain":"chart-3d");
    this.land=terrain;this.rows=[];this.reset();
    this.spinButton=$(terrain?"land-spin":"btn-toggle-rotate");
    this.spinButton.onclick=()=>this.spin(!this.timer);
    this.spin(true);
    this.canvas.onpointerdown=e=>{
      this.spin(false); this.tip.hidden=true;
      this.drag=[e.clientX,e.clientY,this.angle,this.tilt];this.canvas.setPointerCapture(e.pointerId);
    };
    this.canvas.onpointermove=e=>{
      if(!this.drag)return;
      const [x,y,a,t]=this.drag;
      this.angle=a+(e.clientX-x)*.008;
      this.tilt=Cohort.clamp(t+(e.clientY-y)*.004,.12,1.1);
      this.draw();
    };
    this.canvas.onpointerup=e=>{
      if(this.drag&&Math.hypot(e.clientX-this.drag[0],e.clientY-this.drag[1])<4){
        const p=this.pick(e);
        if(p&&this.land){this.tip.textContent=p.info;this.tip.style.left="6px";this.tip.style.top="32px";this.tip.hidden=false}
        if(p&&!this.land)select({value:p.data});
      }
      this.drag=null;
    };
    this.canvas.onpointercancel=()=>this.drag=null;
    this.canvas.ondblclick=()=>{this.spin(false);this.reset();this.draw()};
    this.canvas.onwheel=e=>{
      e.preventDefault();this.zoom=Cohort.clamp(this.zoom-e.deltaY*.001,.65,1.65);this.draw();
    };
  }
  reset(){this.zoom=1;this.angle=.61;this.tilt=.39}
  spin(on) {
    clearInterval(this.timer);this.timer=on?setInterval(()=>{
      if(document.hidden||!this.rows.length||this.drag||!this.tip.hidden)return;
      const rect=this.el.getBoundingClientRect();
      if(rect.bottom<0||rect.top>innerHeight)return;
      this.angle+=.008;this.draw();
    },40):null;
    this.spinButton.textContent=on?"暂停旋转":"开启旋转";
    this.spinButton.setAttribute("aria-pressed",String(on));
  }
  update(rows,level) {
    this.tip.hidden=true;
    if(!this.land){this.rows=rows;this.draw();return}
    const bins=Cohort.matrix(rows,true);
    this.level=level;
    const peak=bins.filter(b=>b.n).sort((a,b)=>b.rate-a.rate||b.n-a.n)[0];
    $("terrain-info").textContent="独立胆固醇分层 · "+rows.length.toLocaleString()+" 人"+(peak?"　峰值 "+peak.rate+"%（"+Cohort.ages[peak.x]+" · "+Cohort.levels[peak.y]+"，"+peak.n+" 人）":" · 暂无样本");
    cancelAnimationFrame(this.anim);
    const prev=this.rows, start=performance.now();
    const tick=t=>{
      const f=Math.min(1,(t-start)/480);
      this.rows=bins.map((b,i)=>{
        const old=prev[i];if(!old?.n||!b.n||f===1)return b;
        return {...b,rate:old.rate+(b.rate-old.rate)*f,risk:old.risk+(b.risk-old.risk)*f};
      });
      this.draw();
      if(f<1)this.anim=requestAnimationFrame(tick);
    };
    if(prev.length) this.anim=requestAnimationFrame(tick);
    else {this.rows=bins;this.draw()}
  }
  draw() {
    if(!this.rows)return;
    this.clear();
    const {w,h,g,rows,land}=this, small=w<480;
    const co=Math.cos(this.angle),si=Math.sin(this.angle),pitch=Math.sin(this.tilt);
    const u=Math.min((w-(small?64:114))/1.42,(h-95)/(1.42*pitch+.74*Math.cos(this.tilt)))*this.zoom;
    const proj=(x,y,z)=>{
      const d=(x-.5)*si-(y-.5)*co;
      return {x:w/2+u*((x-.5)*co+(y-.5)*si),y:h*.49+u*(d*pitch-(z-.5)*.74*Math.cos(this.tilt)),d};
    };
    const xNear=si>=0?1:0, yNear=co>=0?0:1;
    const minAge=Math.min(20,Math.floor(Math.min(20,...rows.map(r=>land?20:r[0]))/4)*4);
    const maxAge=Math.max(68,Math.ceil(Math.max(68,...rows.map(r=>land?68:r[0]))/4)*4);
    const labelsX=land?["<40","40–49","50–54","55–59","60+"]:[0,1,2,3,4].map(i=>minAge+(maxAge-minAge)*i/4);
    const labelsY=land?["正常","正常高值","1级","2级","3级"]:[60,105,150,195,240];
    const zMax=land?100:Math.max(45,Math.ceil(Math.max(0,...rows.map(r=>r[2]))/5)*5);
    const zMin=land?0:Math.min(15,Math.floor(Math.min(15,...rows.map(r=>r[2]))/5)*5);
    for(let i=0;i<=4;i++){
      const t=i/4;
      this.line(proj(t,0,0),proj(t,1,0));this.line(proj(0,t,0),proj(1,t,0));
      this.line(proj(t,1-yNear,0),proj(t,1-yNear,1));this.line(proj(1-xNear,t,0),proj(1-xNear,t,1));
      this.line(proj(0,1-yNear,t),proj(1,1-yNear,t));this.line(proj(1-xNear,0,t),proj(1-xNear,1,t));
      let p=proj(t,yNear,0),q=proj(xNear,t,0),z=proj(1-xNear,yNear,t);
      if(Math.abs(co)>.34||i%2===0)this.text(labelsX[i],p.x+(yNear?1:-1)*si*16,p.y+16,small?9:11);
      if(Math.abs(si)>.34||i%2===0)this.text(labelsY[i],q.x+(xNear?1:-1)*co*(small?19:28),q.y+9,small?9:11);
      if(i>0)this.text(land?i*25+"%":+(zMin+(zMax-zMin)*t).toFixed(1),z.x+(z.x<w/2?-19:19),z.y,10);
    }
    const z=proj(1-xNear,yNear,1);
    this.text(land?"患病率":"BMI",z.x,z.y-18,11,ink(),"center",700);
    if(land) {
      const shades=["#216596","#25bace","#65dfba","#f5bb76","#f26686"];
      const gradient=g.createLinearGradient(w/2-28,0,w/2+60,0);
      shades.forEach((c,i)=>gradient.addColorStop(i/4,c));
      g.fillStyle=gradient;g.fillRect(w/2-28,13,88,6);
      this.text("平均风险分   0%",w/2-35,16,10,ink(),"right");
      this.text("100%   ·   "+Cohort.chol[this.level-1],w/2+66,16,10,ink(),"left");
      if(rows.length)this.surface(proj,shades);
    } else {
      ["未患病","患心血管疾病"].forEach((s,i)=>{
        this.dot({x:w/2-100+i*100,y:16},4,i?"#ff7891":"#35bdeb");
        this.text(s,w/2-89+i*100,16,12,ink(),"left",600);
      });
      this.points=rows.map(r=>({...proj((r[0]-minAge)/(maxAge-minAge),(r[1]-60)/180,(r[2]-zMin)/(zMax-zMin)),data:r,r:1.8+r[4]*1.25,
        info:`${r[3]?"患病":"未患病"} · ${r[6]<0?"模拟":"#"+r[6]}\n${r[0]} 岁　BMI ${r[2]}\n收缩压 ${r[1]} mmHg\n胆固醇 ${Cohort.chol[r[4]-1]}\n模型风险分 ${r[5]}%`})).sort((a,b)=>a.d-b.d);
      for(const p of this.points)this.dot(p,p.r,p.data[3]?"#ff7088bd":"#28bde8ba","#ffffff66",.55);
    }
    if(!this.points.length)this.text("当前条件暂无样本",w/2,h/2,14);
    this.text(land?"年龄段   ×   收缩压分级":"年龄 (岁)   ×   收缩压 (mmHg)",w/2,h-11,11);
  }
  surface(proj,colors) {
    const {rows,g}=this;
    const rgb=colors.map(s=>s.match(/\w\w/g).map(v=>parseInt(v,16)));
    const color=(r,a=1)=>{
      const u=r*.04,i=Math.min(3,Math.floor(u));
      return `rgba(${rgb[i].map((c,k)=>Math.round(c+(rgb[i+1][k]-c)*(u-i))).join(",")},${a})`;
    };
    // Interpolate only cells with four observations, never invent heights in empty groups.
    const faces=[];
    const smooth=t=>t*t*(3-2*t);
    for(let j=0;j<4;j++)for(let i=0;i<4;i++){
      const tile=[0,1,5,6].map(k=>rows[j*5+i+k]);
      if(tile.some(b=>!b.n))continue;
      const vertex=(x,y)=>{
        const u=.55*x+.45*smooth(x),v=.55*y+.45*smooth(y);
        const calc=k=>(1-v)*((1-u)*tile[0][k]+u*tile[1][k])+v*((1-u)*tile[2][k]+u*tile[3][k]);
        const a=(x+i)/4,b=(y+j)/4;
        return {...proj(a,b,calc("rate")/100),floor:proj(a,b,0),risk:calc("risk")};
      };
      const n=8;
      const points=Array.from({length:n+1},(_,y)=>Array.from({length:n+1},(_,x)=>vertex(x/n,y/n)));
      for(let y=0;y<n;y++)for(let x=0;x<n;x++){
        const v=[points[y][x],points[y][x+1],points[y+1][x+1],points[y+1][x]];
        faces.push({v,d:(v[0].d+v[2].d)/2,r:(v[0].risk+v[2].risk)/2,x,y});
      }
    }
    faces.sort((a,b)=>a.d-b.d);
    for(const floor of [true,false])for(const f of faces){
      const p=floor?f.v.map(v=>v.floor):f.v;
      g.beginPath();p.forEach(v=>g.lineTo(v.x,v.y));g.closePath();
      g.fillStyle=g.strokeStyle=color(f.r,floor?.16:.93);g.lineWidth=floor?.3:.9;g.fill();g.stroke();
      if(!floor){
        if(!f.x)this.line(p[0],p[3],"#ffffff80",1.3);
        if(!f.y)this.line(p[0],p[1],"#ffffff80",1.3);
      }
    }
    const bins=rows.filter(b=>b.n);
    const peak=Math.max(...bins.map(b=>b.rate));
    for(const b of bins){
      const p=proj(b.x/4,b.y/4,b.rate/100);
      if(!faces.length)this.line(proj(b.x/4,b.y/4,0),p,color(b.risk,.6),3);
      if(b.rate===peak)this.dot(p,10,color(b.risk,.32),"#ffffff77");
      this.dot(p,b.rate===peak?5:3,color(b.risk),"#ffffffdc",1.3);
      this.points.push({...p,r:15,info:`${Cohort.ages[b.x]} · ${Cohort.levels[b.y]}\n患病率   ${b.rate.toFixed(2)}%\n平均风险分   ${b.risk.toFixed(2)}%\n样本   ${b.n.toLocaleString()} 人`});
    }
  }
}

