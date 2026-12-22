// 01 · One position per age × systolic-pressure group. Empty cells have no bar.
const BarScale=(()=>{
  const stops=["#2879de","#2bbbd5","#f7dc63","#ff8048","#e73256"];
  const channels=stops.map(s=>s.match(/\w\w/g).map(v=>parseInt(v,16)));
  function color(score){
    const p=Cohort.clamp(score,0,100)/25,i=Math.min(3,Math.floor(p));
    return "#"+channels[i].map((a,k)=>Math.round(a+(channels[i+1][k]-a)*(p-i)).toString(16).padStart(2,"0")).join("");
  }
  // Stagger the five age columns. With empty bins we never morph one group into another.
  function wave(t,x){
    const u=Cohort.clamp((t-x*.075)/.7,0,1);
    return u*u*(3-2*u);
  }
  return {stops,color,wave,ages:["<40","40–49","50–54","55–59","60+"],
    pressure:["正常","正常高值","1级高血压","2级高血压","3级高血压"],
    short:["正常","正常高值","1级","2级","3级"]};
})();

// Orthographic glass rims. The GL layer still owns the data, lighting and picking.
// Order each rectangle from its nearest corner, through one side, to the back.
const GlassBars=(()=>{
  const box=[154,132,76],fraction=.45;
  const size=[box[0]*fraction/5,box[1]*fraction/5];
  const corners=(sx,sy)=>[[sx,sy],[-sx,sy],[-sx,-sy],[sx,-sy]];
  function path(pts,close=true){
    const p=new Path2D();
    p.moveTo(pts[0].x,pts[0].y);
    for(let i=1;i<pts.length;i++)p.lineTo(pts[i].x,pts[i].y);
    if(close)p.closePath();
    return p;
  }
  function draw(g,base,top,color,scale,dark,overlay,hot=false){
    const cap=path(top);
    const faces=[
      path([base[0],base[1],top[1],top[0]]),
      path([base[0],base[3],top[3],top[0]]),
      cap
    ];
    const flat=Math.abs(top[0].y-base[0].y)<.6;
    g.save();
    g.lineJoin="round";g.lineCap="round";
    if(overlay){
      // Attenuate only rims that are behind this glass face, not the GL image itself.
      g.globalCompositeOperation="destination-out";
      g.fillStyle="rgba(0,0,0,.77)";
      g.fill(path([base[1],base[0],base[3],top[3],top[2],top[1]]));
      g.globalCompositeOperation="source-over";
    }else{
      g.fillStyle=color+(dark?"56":"66");g.fill(faces[0]);
      g.fillStyle=color+(dark?"7d":"83");g.fill(faces[1]);
      g.fillStyle=color+(dark?"9b":"ac");g.fill(cap);
    }
    const edge=path([top[1],base[1],base[0],base[3],top[3]],false);
    edge.moveTo(base[0].x,base[0].y);edge.lineTo(top[0].x,top[0].y);
    if(!flat){
      const shade=g.createLinearGradient(0,top[0].y,0,base[0].y);
      shade.addColorStop(0,color+"32");shade.addColorStop(.6,color+"05");shade.addColorStop(1,color+"22");
      g.fillStyle=shade;g.fill(faces[0]);g.fill(faces[1]);
    }
    g.fillStyle=dark?"#ffffff1c":"#ffffff2e";g.fill(cap);
    // Soft, colour-matched halo and a thin highlight. Keep pale themes legible.
    g.lineWidth=(hot?2.2:1.32)*scale;
    g.strokeStyle=color;
    g.shadowBlur=(hot?18:10)*scale;
    g.shadowColor=color+(dark?"e0":"75");
    if(!flat)g.stroke(edge);
    g.stroke(cap);
    g.shadowBlur=0;
    g.lineWidth=(hot?1.4:.94)*scale;
    g.strokeStyle=dark?(hot?"#ffffffcb":"#ffffff40"):"#10254552";
    if(!flat)g.stroke(edge);
    g.lineWidth=(hot?1.6:1.25)*scale;
    g.strokeStyle=dark?(hot?"#ffffff":"#ffffff80"):"#17354939";
    g.stroke(cap);
    g.restore();
    return faces;
  }
  function render(chart,canvas,bins,motion,hot){
    const g=canvas.getContext("2d"),w=canvas.width/2,h=canvas.height/2;
    g.clearRect(0,0,w,h);
    const model=chart.getModel();
    const camera=model.getSeriesByIndex(0)?.coordinateSystem?.viewGL?.camera;
    if(!camera||!w||!h)return;
    // Use the actual camera matrices for auto-rotation, drag, zoom and resize.
    const v=camera.viewMatrix.array,p=camera.projectionMatrix.array;
    const project=(x,y,z)=>({
      x:w*.5*(1+p[12]+p[0]*(v[0]*x+v[4]*y+v[8]*z+v[12])),
      y:h*.5*(1-p[13]-p[5]*(v[1]*x+v[5]*y+v[9]*z+v[13]))
    });
    const signs=corners(v[2]>=0?1:-1,v[10]>=0?1:-1);
    const bars=[];
    model.eachSeries(series=>{
      const data=series.getData(),x=series.seriesIndex;
      for(let i=0;i<data.count();i++){
        const index=x+data.getRawDataItem(i).value[1]*5;
        const b=bins[index];
        if(!b?.n)continue;
        const [base,,dims]=data.getItemLayout(i);
        const [cx,cy,cz]=base;
        let height=dims[1];
        const k=motion.progress[x];
        if(k<1){
          const old=Math.max(.1,motion.from[index].glucoseRate*box[2]/motion.max);
          height=old+(height-old)*k;
        }
        const layer=y=>signs.map(([dx,dz])=>project(cx+dx*dims[0]/2,y,cz+dz*dims[2]/2));
        bars.push({index,base:layer(cy),top:layer(cy+height),color:BarScale.color(b.risk),depth:v[2]*cx+v[10]*cz});
      }
    });
    const scale=Cohort.clamp(h/352,.82,1.5),dark=isDark();
    bars.sort((a,b)=>a.depth-b.depth);
    for(const b of bars)draw(g,b.base,b.top,b.color,scale,dark,true,hot===b.index);
  }
  return {box,size,fraction,corners,draw,render};
})();


class RiskBars {
  static labels={all:["当前样本"],cholesterol:Cohort.chol,bmi:["偏瘦","正常","超重","肥胖"]};
  // A zero baseline and one common axis for every slice of the same comparison.
  static glucoseAxis(layers){
    const peak=Math.max(0,...layers.flat().map(b=>b.glucoseRate));
    const [max,step]=[[10,2],[20,5],[25,5],[30,5],[35,5],[40,10],[50,10],[60,10],[80,20],[100,20]]
      .find(([limit])=>limit===100||peak<=limit*.95);
    return {max,step};
  }
  static bmiRanges=["< 18.5","18.5 至 < 24","24 至 < 28","≥ 28"];
  constructor(){
    this.el=$("chart-terrain");
    this.host=$("bar-plot");
    this.key=$("bar-key");
    this.rims=$("bar-rims");
    this.hot=-1;
    this.spinning=true;
    this.visible=true;
    this.reduced=matchMedia("(prefers-reduced-motion: reduce)");
    this.bins=[];
    this.axis={max:100,step:20};
    this.bindEnlarge();
    $("land-spin").onclick=()=>this.spin(!this.spinning);
    $("bars-png").onclick=()=>{
      stopChol();
      try{exportChartPng(this,"3D血糖偏高占比_"+this.layerName.replace(" · ","_"))}
      catch{showToast("柱状图尚未准备好，请稍后重试。","error")}
    };
    this.host.addEventListener("dblclick",()=>this.reset());
    this.host.addEventListener("pointerdown",()=>{if(this.spinning)this.spin(false)},true);
    this.host.addEventListener("wheel",()=>{if(this.spinning)this.spin(false)},{passive:true,capture:true});
    this.host.addEventListener("webglcontextlost",()=>{
      if(this.gl)this.useCanvas();
    },true);
    new IntersectionObserver(([entry])=>{
      if(this.visible===entry.isIntersecting)return;
      this.visible=entry.isIntersecting;this.syncSpin();
    }).observe(this.el);
    document.addEventListener("visibilitychange",()=>this.syncSpin());
  }
  bindEnlarge(){
    const card=$("terrain"),button=$("bars-expand");
    const dialog=document.createElement("dialog");
    if(!dialog.showModal){button.hidden=true;return}
    dialog.className="bars-dialog";
    dialog.setAttribute("aria-labelledby","bars-title");
    card.parentElement.append(dialog);
    const space=document.createElement("div");
    space.setAttribute("aria-hidden","true");
    button.onclick=()=>{
      if(dialog.open)return dialog.close();
      space.style.height=card.offsetHeight+"px";
      card.replaceWith(space);
      dialog.append(card);
      button.textContent="还原";
      button.title="退出放大视图（Esc）";
      dialog.showModal();
    };
    dialog.addEventListener("close",()=>{
      space.replaceWith(card);
      button.textContent="放大";
      button.title="放大查看 3D 聚合柱状图";
      button.focus({preventScroll:true});
    });
  }
  get small(){return this.el.clientWidth<510}
  get moving(){return this.spinning&&this.visible&&!document.hidden&&this.bins.some(b=>b.n)}
  spin(on){
    this.spinning=on;
    $("land-spin").textContent=on?"暂停旋转":"开启旋转";
    $("land-spin").setAttribute("aria-pressed",String(on));
    this.syncSpin();
  }
  changeView(viewControl){
    // A camera-only update reuses the last series in ECharts GL. Prevent it
    // from replaying that layer's old height interpolation on just the rims.
    this.motion={max:this.axis.max,from:this.bins,progress:Array(5).fill(1)};
    this.until=0;
    this.gl.setOption({grid3D:{viewControl},
      series:BarScale.ages.map((_,x)=>({id:"age-"+x,animation:false}))});
  }
  syncSpin(){
    if(this.gl&&this.hasGrid){
      this.changeView({autoRotate:this.moving});
    }else this.backup?.rotate(this.moving);
  }
  reset(){
    this.spin(false);
    if(this.gl&&this.hasGrid)this.changeView(this.camera());
    if(this.backup){this.backup.reset();this.backup.draw()}
  }
  camera(){
    const ratio=this.host.clientWidth/Math.max(1,this.host.clientHeight);
    return {
      projection:"orthographic",orthographicSize:Math.max(193,(this.small?263:290)/ratio),
      minOrthographicSize:100,maxOrthographicSize:400,animation:false,
      alpha:28,beta:30,minAlpha:14,maxAlpha:65,distance:250,
      minDistance:118,maxDistance:410,center:[0,-4,0],
      autoRotate:this.moving,autoRotateSpeed:3.5,autoRotateAfterStill:0,
      panSensitivity:0,rotateSensitivity:1.15,zoomSensitivity:.85,damping:.78
    };
  }
  init(){
    const probe=document.createElement("canvas");
    const gl=probe.getContext("webgl",{alpha:true})||probe.getContext("experimental-webgl");
    if(!gl)return this.useCanvas();
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    try{
      if(!echarts.SeriesModel.getClass("series","bar3D"))return this.useCanvas();
      this.gl=echarts.init(this.host,null,{renderer:"canvas",devicePixelRatio:Math.min(2,Math.max(1.5,window.devicePixelRatio||1))});
      this.gl.on("rendered",()=>this.drawRims());
      this.gl.on("mouseover",e=>{
        if(e.seriesType==="bar3D")this.hot=e.value[0]+5*e.value[1];
      });
      this.gl.on("mouseout",()=>this.hot=-1);
      this.gl.on("globalout",()=>{if(this.hot!==-1){this.hot=-1;this.drawRims()}});
      this.host.dataset.renderer="ECharts GL · bar3D";
    }catch{this.useCanvas()}
  }
  useCanvas(){
    if(this.backup)return;
    const old=this.gl;
    this.gl=null;
    this.rims.width=this.rims.width;
    try{old?.dispose()}catch{}
    this.host.replaceChildren();
    this.host.dataset.renderer="Canvas";
    this.backup=new CanvasBars(this);
    this.backup.update(this.bins,false);
    this.backup.rotate(this.moving);
  }
  tooltip(b){
    return [Cohort.ages[b.x]+" · "+Cohort.levels[b.y],this.layerName,
      "血糖偏高占比（含很高）　"+b.glucoseRate.toFixed(2)+"%",
      "偏高 "+b.high.toLocaleString()+" 人 · 很高 "+b.veryHigh.toLocaleString()+" 人",
      "合计 "+(b.high+b.veryHigh).toLocaleString()+" 人 / 样本 "+b.n.toLocaleString()+" 人",
      "平均模型风险分　"+b.risk.toFixed(2)].join("\n");
  }
  update(bins,by,index,available,axis=RiskBars.glucoseAxis([bins])){
    const was=this.bins,stableScale=this.axis.max===axis.max;
    this.axis=axis;
    const layer=RiskBars.labels[by][index];
    this.layerName=by==="all"?layer:(by==="bmi"?"BMI":"胆固醇")+" · "+layer;
    this.bins=bins;
    this.hot=-1;
    const valid=bins.filter(b=>b.n);
    this.total=valid.reduce((sum,b)=>sum+b.n,0);
    const elevated=valid.reduce((sum,b)=>sum+b.high+b.veryHigh,0);
    const peak=valid.slice().sort((a,b)=>b.glucoseRate-a.glucoseRate||b.n-a.n)[0];
    const chip=(label,value)=>{
      const span=document.createElement("span"),text=document.createElement("b");
      text.textContent=value;span.append(label+" ",text);return span;
    };
    $("terrain-info").replaceChildren(
      ...(by==="all"?[]:[chip(this.layerName,by==="bmi"?"("+RiskBars.bmiRanges[index]+" kg/m²)":"")]),
      chip("样本",this.total.toLocaleString()+" 人"),
      chip("偏高及很高",this.total?elevated.toLocaleString()+" 人（"+(elevated/this.total*100).toFixed(2)+"%）":"—"),
      chip("最高占比",peak?peak.glucoseRate.toFixed(1)+"% · "+BarScale.ages[peak.x]+" 岁 / "+BarScale.short[peak.y]+"（"+peak.n.toLocaleString()+" 人）":"—"));
    $("bar-empty").hidden=!!this.total;
    $("bar-empty").textContent=available?"当前范围暂无有效样本，请调整筛选条件":"暂未取得样本明细";
    $("land-spin").disabled=$("bars-png").disabled=!this.total;
    this.host.setAttribute("aria-label",this.layerName+"，"+this.total+" 人，"+valid.length+" 个有效分箱。柱高为血糖偏高占比（含很高），颜色为平均模型风险分。拖动旋转，滚轮缩放，双击复位。");
    const animate=stableScale&&!!this.total&&was.some(b=>b.n)&&this.visible&&!this.reduced.matches&&
      bins.some((b,i)=>b.n!==was[i]?.n||b.glucoseRate!==was[i]?.glucoseRate||b.risk!==was[i]?.risk);
    this.drawKey();
    if(!this.gl&&!this.backup&&this.total)this.init();
    if(this.backup){this.backup.update(bins,animate);this.backup.rotate(this.moving);return}
    if(!this.gl)return;
    if(!this.total){this.gl.clear();this.hasGrid=false;return}
    try{
      this.gl.dispatchAction({type:"hideTip"});
      this.renderGL(animate,was);
    }catch{this.useCanvas()}
  }
  drawRims(){
    if(this.gl&&this.total&&this.motion)GlassBars.render(this.gl,this.rims,this.bins,this.motion,this.hot);
  }
  renderGL(animate,was){
    const motion=this.motion={max:this.axis.max,from:was,progress:Array(5).fill(1)};
    const [boxWidth,boxDepth,boxHeight]=GlassBars.box;
    const opacity=isDark() ? .43 : .51;
    const small=this.small;
    const axis={color:ink(),fontSize:small?10:this.host.clientHeight>=480?13:11,fontWeight:500};
    const labels={show:true,margin:small?6:10,interval:0,textStyle:axis};
    const splitLine={show:true,lineStyle:{width:1,color:isDark()?"#35516a":"#ccddea"}};
    const axisLine={lineStyle:{width:1.2,color:isDark()?"#7395af":"#7796ab"}};
    const series=BarScale.ages.map((label,x)=>{
      const bins=this.bins.filter(b=>b.x===x&&b.n);
      const samePositions=was.filter(b=>b.x===x&&b.n).map(b=>b.y).join()===bins.map(b=>b.y).join();
      const tween=!!(animate&&samePositions&&bins.length);
      if(tween)motion.progress[x]=0;
      return {
        id:"age-"+x,name:label+" 岁",type:"bar3D",coordinateSystem:"cartesian3D",
        data:bins.map(b=>({
          name:b.x+":"+b.y,
          value:[b.x,b.y,b.glucoseRate,b.risk],
          itemStyle:{color:BarScale.color(b.risk),opacity}
        })),
        encode:{x:0,y:1,z:2},barSize:GlassBars.size,shading:"lambert",bevelSize:0,
        label:{show:false},emphasis:{label:{show:false},itemStyle:{opacity:.76}},
        animation:tween,animationDurationUpdate:970,
        animationEasingUpdate:t=>{
          // The rim and bar share the same easing clock, including rapid slider changes.
          const k=BarScale.wave(t,x);
          motion.progress[x]=k;
          return k;
        }
      };
    });
    const viewControl=this.hasGrid?{autoRotate:this.moving}:this.camera();
    this.gl.setOption({
      backgroundColor:"transparent",
      tooltip:{trigger:"item",confine:true,backgroundColor:panelColor(),borderColor:gridColor(),
        textStyle:{color:ink(),fontSize:12},transitionDuration:0,
        formatter:p=>{
          const b=this.bins[p.value[0]+5*p.value[1]];
          return b?.n?this.tooltip(b).replace(/</g,"&lt;").replace(/\n/g,"<br>"):"";
        }},
      xAxis3D:{type:"category",name:"",data:BarScale.ages,axisLabel:labels},
      yAxis3D:{type:"category",name:"",data:this.host.clientHeight<430||this.host.clientWidth<630?BarScale.short:BarScale.pressure,axisLabel:labels},
      zAxis3D:{type:"value",name:"",min:0,max:this.axis.max,interval:this.axis.step,axisLabel:{...labels,formatter:v=>v+"%"}},
      grid3D:{show:true,boxWidth,boxDepth,boxHeight,viewControl,
        axisLine,axisTick:{show:false},axisPointer:{show:false},splitLine,
        light:{main:{intensity:.67,alpha:43,beta:30,shadow:false},ambient:{intensity:.7}},
        temporalSuperSampling:{enable:false},postEffect:{enable:false}},
      series
    });
    this.hasGrid=true;
    this.until=animate?performance.now()+1000:0;
  }
  resize(){
    this.drawKey();
    if(this.gl){
      this.gl.resize();
      if(this.hasGrid){
        const {orthographicSize}=this.camera();
        this.changeView({orthographicSize});
        this.renderGL(false,this.bins);
      }
    }else this.backup?.resize();
  }
  drawKey(){
    const w=this.el.clientWidth,h=this.el.clientHeight,small=this.small;
    this.rims.width=2*w;this.rims.height=2*h;
    this.rims.getContext("2d").scale(2,2);
    this.key.width=2*w;this.key.height=2*h;
    const g=this.key.getContext("2d");
    g.scale(2,2);
    const text=(s,x,y,align="center",size=11)=>{
      g.fillStyle=ink();g.font="600 "+size+"px 'Segoe UI','Microsoft YaHei',sans-serif";
      g.textBaseline="middle";g.textAlign=align;g.fillText(s,x,y);
    };
    if(small){
      const start=w*.42,end=w*.78;
      const grad=g.createLinearGradient(start,0,end,0);
      BarScale.stops.forEach((c,i)=>grad.addColorStop(i/4,c));
      g.fillStyle=grad;g.fillRect(start,13,end-start,6);
      text("平均风险分  0",start-7,16,"right");
      text("100",end+7,16,"left");
    }else{
      const x=w-56,y=h*.24,size=h*.53;
      const grad=g.createLinearGradient(x,y+size,x,y);
      BarScale.stops.forEach((c,i)=>grad.addColorStop(i/4,c));
      g.fillStyle=grad;g.fillRect(x,y,11,size);
      text("平均风险分",x+9,y-18);
      for(let i=0;i<=4;i++){
        g.fillStyle=panelColor();g.fillRect(x+6,y+i*size/4,5,1);
        text(String(100-25*i),x+17,y+i*size/4,"left");
      }
    }
    if(!small){
      text("血糖偏高占比 (%)",10,20,"left",12);
      text("年龄段   ×   收缩压分级",10,h-16,"left");
    }
  }
  getDataURL(){
    // Finish any interpolation before the snapshot and composite GL with the scale.
    if(this.gl&&this.hasGrid&&this.until>performance.now())this.renderGL(false,this.bins);
    if(this.backup)this.backup.finish();
    const c=document.createElement("canvas"),w=this.key.width,h=this.key.height;
    c.width=w;c.height=h+62;
    const g=c.getContext("2d");
    g.fillStyle=panelColor();g.fillRect(0,0,w,c.height);
    this.gl?.getZr().refreshImmediately();
    for(const canvas of this.host.querySelectorAll("canvas"))g.drawImage(canvas,0,0,w,h);
    if(this.gl){
      this.drawRims();
      g.drawImage(this.rims,0,0);
    }
    g.drawImage(this.key,0,0);
    g.fillStyle=ink();g.font="bold "+(this.small?19:24)+"px 'Microsoft YaHei',sans-serif";g.textAlign="center";
    g.fillText(this.layerName+"　·　"+this.total.toLocaleString()+" 人　·　年龄段 × 收缩压分级　·　Z 血糖偏高占比（含很高）　·　颜色 平均模型风险分",w/2,h+36,w-30);
    return c.toDataURL("image/png");
  }
}

// The same bins and scale remain interactive on machines without WebGL.
class CanvasBars extends Plot {
  constructor(owner){
    super("bar-plot");
    this.owner=owner;
    this.reset();
    const c=this.canvas;
    c.addEventListener("pointerdown",e=>{
      this.tip.hidden=true;
      this.drag=[e.clientX,e.clientY,this.angle,this.tilt];
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener("pointermove",e=>{
      if(!this.drag)return;
      this.angle=this.drag[2]+(e.clientX-this.drag[0])*.011;
      this.tilt=Cohort.clamp(this.drag[3]+(e.clientY-this.drag[1])*.006,.19,1.06);
      this.draw();
    });
    c.addEventListener("lostpointercapture",()=>this.drag=null);
    c.addEventListener("wheel",e=>{
      e.preventDefault();
      this.zoom=Cohort.clamp(this.zoom*Math.exp(-e.deltaY*.001),.65,1.5);
      this.draw();
    },{passive:false});
  }
  reset(){this.angle=Math.PI/6;this.tilt=28*Math.PI/180;this.zoom=1}
  rotate(on){
    clearInterval(this.timer);
    if(on)this.timer=setInterval(()=>{
      if(this.tip.hidden&&!this.drag&&!document.hidden){
        this.angle+=.00305;
        this.draw();
      }
    },50);
  }
  update(rows,animate){
    cancelAnimationFrame(this.frame);
    this.tip.hidden=true;
    const from=this.values;
    this.rows=rows;
    if(!animate||!from)return this.finish();
    const start=performance.now();
    const move=now=>{
      const t=(now-start)/970;
      if(t>=1)return this.finish();
      this.values=rows.map((b,i)=>{
        const p=BarScale.wave(t,b.x),a=from[i];
        return {...b,glucoseRate:a.glucoseRate+(b.glucoseRate-a.glucoseRate)*p,risk:a.n?a.risk+(b.risk-a.risk)*p:b.risk};
      });
      this.draw();
      this.frame=requestAnimationFrame(move);
    };
    this.frame=requestAnimationFrame(move);
  }
  finish(){
    cancelAnimationFrame(this.frame);
    this.values=this.rows;
    this.draw();
  }
  pick(e){
    return this.points.slice().reverse().find(p=>this.g.isPointInPath(p.path,e.offsetX*2,e.offsetY*2));
  }
  draw(){
    if(!this.values)return;
    this.clear();
    if(!this.owner.total)return;
    const small=this.owner.small,g=this.g,co=Math.cos(this.angle),si=Math.sin(this.angle);
    const pitch=Math.sin(this.tilt),height=.85*Math.cos(this.tilt);
    const u=Math.min((this.w-(small?77:201))/1.415,this.h*1.08)*this.zoom;
    const v=(this.h-(small?99:87))/(1.415*pitch+height)*this.zoom;
    const depth=(x,y)=>(x-.5)*si-(y-.5)*co;
    const project=(x,y,z)=>({
      x:this.w/2-(small?0:21)+u*((x-.5)*co+(y-.5)*si),
      y:this.h*.51+v*(depth(x,y)*pitch-(z-.5)*height)
    });
    const nearX=si>0?1:0,nearY=co>0?0:1;
    const farX=1-nearX,farY=1-nearY;
    const mesh=isDark()?"#354c64":"#cadddf";
    const title=(s,p,align="center",dy=0)=>this.text(s,p.x,p.y+dy,small?10:11,ink(),align);
    for(let i=0;i<=5;i++){
      const q=i/5;
      this.line(project(q,0,0),project(q,1,0),mesh);
      this.line(project(0,q,0),project(1,q,0),mesh);
      this.line(project(q,farY,0),project(q,farY,1),mesh);
      this.line(project(farX,q,0),project(farX,q,1),mesh);
    }
    const {max,step}=this.owner.axis;
    for(let value=0;value<=max;value+=step){
      const q=value/max;
      this.line(project(0,farY,q),project(1,farY,q),mesh);
      this.line(project(farX,0,q),project(farX,1,q),mesh);
      const p=co*si>0?project(farX,nearY,q):project(nearX,farY,q);
      title(value+"%",{x:p.x-6,y:p.y},"right");
    }
    const bars=this.values.filter(b=>b.n).map(b=>({...b,cx:(b.x+.5)/5,cy:(b.y+.5)/5}));
    bars.sort((a,b)=>depth(a.cx,a.cy)-depth(b.cx,b.cy));
    const r=GlassBars.fraction/10,signs=GlassBars.corners(nearX?1:-1,nearY?1:-1);
    const scale=Cohort.clamp(this.h/352,.82,1.5),dark=isDark();
    for(const b of bars){
      const layer=z=>signs.map(([dx,dy])=>project(b.cx+dx*r,b.cy+dy*r,z));
      const faces=GlassBars.draw(g,layer(0),layer(b.glucoseRate/this.owner.axis.max),BarScale.color(b.risk),scale,dark,false);
      const info=this.owner.tooltip(this.rows[b.y*5+b.x]);
      for(const path of faces)this.points.push({path,info});
    }
    for(let i=0;i<5;i++){
      const q=(i+.5)/5;
      const a=project(q,nearY,0),b=project(nearX,q,0);
      if(Math.abs(co)>.28||i%2===0)title(BarScale.ages[i],a,"center",15);
      if(Math.abs(si)>.28||i%2===0)title((small||Math.abs(si)<.54||this.w<620?BarScale.short:BarScale.pressure)[i],b,si*co>0?"left":"right",16);
    }
  }
}
