// Each half has unit mass. Shared bandwidth and density scale within a pair keep widths comparable.
const DistributionStats = (() => {
  const metrics=[
    {key:"age_years",name:"年龄",unit:"岁",domain:[20,70],step:10,h:1.75},
    {key:"bmi",name:"BMI",unit:"",domain:[15,45],step:5,h:1.05},
    {key:"ap_hi",name:"收缩压",unit:"mmHg",domain:[80,200],step:20,h:5.2},
    {key:"ap_lo",name:"舒张压",unit:"mmHg",domain:[50,120],step:10,h:3.3}
  ];
  const discrete=[
    ["cholesterol","胆固醇等级",["正常","偏高","很高"],1],
    ["gluc","血糖等级",["正常","偏高","很高"],1],
    ["active","规律运动",["规律运动","缺乏运动"],0]
  ];
  // Exact linear-interpolated order statistics from value counts (including repeated readings).
  function describe(map) {
    if(!map.size)return null;
    const values=Array.from(map).sort((a,b)=>a[0]-b[0]);
    const n=values.reduce((s,[,count])=>s+count,0);
    function at(i) {
      for(const [v,c] of values){if(i<c)return v;i-=c}
      return values.at(-1)[0];
    }
    const quantile=p=>{
      const i=(n-1)*p;
      return at(Math.floor(i))+(i%1)*(at(Math.ceil(i))-at(Math.floor(i)));
    };
    return {n,values,low:quantile(.05),q1:quantile(.25),mid:quantile(.5),q3:quantile(.75),high:quantile(.95)};
  }
  function summarize(rows) {
    const hist=metrics.map(()=>[new Map(),new Map()]);
    const groups=discrete.map(([key,title,labels])=>({key,title,parts:labels.map(name=>({name,n:[0,0]}))}));
    const counts=[0,0];
    for(const row of rows) {
      const d=row.cardio;
      if(d!==0&&d!==1)continue;
      counts[d]++;
      for(let i=0;i<metrics.length;i++) {
        const v=row[metrics[i].key],map=hist[i][d];
        if(Number.isFinite(v))map.set(v,(map.get(v)||0)+1);
      }
      for(const group of groups) {
        const index=group.key==="active"?1-row.active:row[group.key]-1;
        const part=group.parts[index];
        if(part)part.n[d]++;
      }
    }
    return {counts,groups,pairs:hist.map(pair=>pair.map(describe))};
  }
  // Evaluate a Gaussian KDE at uniformly spaced y positions. Ignore tails beyond 4 bandwidths.
  function shape(metric,pair,full) {
    let [lo,hi]=metric.domain,step=metric.step;
    const h=metric.h;
    for(const s of pair)if(s){
      const min=full?s.values[0][0]:s.low, max=full?s.values.at(-1)[0]:s.high;
      lo=Math.min(lo,Math.floor((min-h)/step)*step);
      hi=Math.max(hi,Math.ceil((max+h)/step)*step);
    }
    while((hi-lo)/step>8)step*=2;
    hi=lo+Math.ceil((hi-lo)/step)*step;
    const bins=160,delta=(hi-lo)/bins;
    const curves=pair.map(s=>{
      const density=new Float64Array(bins+1);
      if(s&&s.values.length>1)for(const [v,n] of s.values){
        const start=Math.max(0,Math.ceil((v-4*h-lo)/delta));
        const end=Math.min(bins,Math.floor((v+4*h-lo)/delta));
        for(let i=start;i<=end;i++){
          const z=(lo+i*delta-v)/h;
          density[i]+=(n/s.n)*Math.exp(-.5*z*z);
        }
      }
      return density;
    });
    const max=Math.max(1e-12,...curves[0],...curves[1]);
    return {lo,hi,step,curves,max};
  }
  return {metrics,summarize,shape};
})();

class Distribution extends Plot {
  constructor(){
    super("chart-distribution");
    this.full=false;
    this.canvas.setAttribute("role","img");
    $("distribution-scale").onclick=()=>{
      this.full=!this.full;
      $("distribution-scale").textContent=this.full?"聚焦主体":"完整范围";
      $("distribution-scale").setAttribute("aria-pressed",this.full);
      this.draw();
    };
    this.canvas.addEventListener("pointerdown",e=>{
      const hit=this.pick(e);
      if(!hit)return;
      this.tip.textContent=hit.info;this.tip.hidden=false;
      this.tip.style.left=Math.max(0,Math.min(this.w-this.tip.offsetWidth-3,e.offsetX+12))+"px";
      this.tip.style.top=Math.max(0,Math.min(this.h-this.tip.offsetHeight,e.offsetY+8))+"px";
    });
  }
  resize(){
    const w=this.el.clientWidth;
    this.el.style.height=(w>=935?Math.min(590,Math.max(480,w*.425)):w>=610?836:1070)+"px";
    super.resize();
  }
  update(rows){
    this.data=DistributionStats.summarize(rows);
    const [a,b]=this.data.counts;
    $("dist-healthy").textContent=a.toLocaleString();
    $("dist-disease").textContent=b.toLocaleString();
    this.canvas.setAttribute("aria-label","未患病 "+a+" 人，患病 "+b+" 人。"+
      this.data.pairs.map((pair,i)=>DistributionStats.metrics[i].name+"中位数分别为"+pair.map(s=>s?this.fmt(s.mid):"无样本").join("、")).join("。"));
    this.draw();
  }
  fmt(v){return Number(v.toFixed(2))}
  pick(e){return this.hits?.find(r=>e.offsetX>=r.x&&e.offsetX<r.x+r.w&&e.offsetY>=r.y&&e.offsetY<=r.y+r.h)}
  box(x,y,w,h,r,fill){
    if(w<=0||h<=0)return;
    const g=this.g;g.beginPath();g.roundRect(x,y,w,h,r);g.fillStyle=fill;g.fill();
  }
  draw(){
    if(!this.data||!this.w)return;
    this.clear();this.hits=[];this.tip.hidden=true;
    this.fg=isDark()?"#eef6ff":"#142c43";
    this.colors=isDark()?["#1bd4e7","#ff5579"]:["#00899e","#d93759"];
    this.names=["未患病","患心血管疾病"];
    const {w,h,g}=this,side=w>=935,two=w<610;
    const fontSize=dashboardLabelSize(this.el);
    if(!this.data.counts.some(Boolean)){
      this.text("当前条件暂无样本",w/2,h/2,15);return;
    }
    const sep=side?w*.655:w,groupX=side?sep+24:4,groupTop=side?18:two?660:426;
    const col=(sep-(side?18:0))/(two?2:4);
    const tall=side?h-48:two?290:365;
    this.text(w<470?"连续生理指标 · 分裂小提琴图":"连续生理指标分布对比  ·  分裂小提琴图",4,18,fontSize+2,this.fg,"left",700);
    g.setLineDash([4,5]);
    if(side)this.line({x:sep,y:6},{x:sep,y:h-10},gridColor(),1.5);
    else this.line({x:0,y:groupTop-22},{x:w,y:groupTop-22},gridColor(),1.5);
    g.setLineDash([]);
    for(let i=0;i<4;i++){
      this.violin(i,(i%(two?2:4))*col,44+(two&&i>=2?301:0),col,tall);
    }
    this.text(w<470?"离散因子 · 患病构成":"离散因子患病构成  ·  100% 堆叠",groupX,groupTop,fontSize+2,this.fg,"left",700);
    const unit=(h-groupTop-24)/11;
    let y=groupTop+19;
    for(const group of this.data.groups){
      this.text(group.title,groupX,y+unit*.55,fontSize,this.fg,"left",700);
      y+=unit;
      for(const part of group.parts){
        this.bar(group.title,part,groupX,y,w-groupX-6,unit);
        y+=unit;
      }
    }
  }
  violin(index,x,y,w,h){
    const metric=DistributionStats.metrics[index],pair=this.data.pairs[index];
    const {lo,hi,step,curves,max}=DistributionStats.shape(metric,pair,this.full);
    const small=w<148,top=y+43,bottom=y+h-22,mid=x+w*.55,reach=w*.356;
    const fontSize=this.fullscreen ? Math.min(dashboardLabelSize(this.el),Math.max(13,Math.floor(w/10))) :
      w<200 ? 11 : plotLabelSize(this.w);
    const axisX=x+fontSize*2.2;
    const pos=v=>bottom-(bottom-top)*(v-lo)/(hi-lo);
    const {g}=this;
    const title=metric.name+(metric.unit?" ("+metric.unit+")":"");
    this.text(title,x+w*.52,y+13,fontSize+1,this.fg,"center",700);
    for(let v=lo;v<=hi;v+=step){
      this.text(v,axisX,pos(v),fontSize,ink(),"right");
      this.line({x:axisX+4,y:pos(v)},{x:x+w-5,y:pos(v)});
    }
    g.setLineDash([4,4]);this.line({x:mid,y:top},{x:mid,y:bottom},isDark()?"#55738d":"#aac0d1");g.setLineDash([]);
    for(let i=0;i<2;i++){
      const info=pair[i],sign=i===0?-1:1,c=this.colors[i],a=curves[i];
      const region={x:i===0?x:mid,y,w:i===0?mid-x:x+w-mid,h};
      if(!info){
        this.text("无样本",mid+sign*w*.21,(top+bottom)/2,this.fullscreen?fontSize:10,ink());
        this.hits.push({...region,info:this.names[i]+" · 无样本"});continue;
      }
      this.hits.push({...region,info:[title+" · "+this.names[i],info.n.toLocaleString()+" 人","中位数   "+this.fmt(info.mid),
        "四分位区间   "+this.fmt(info.q1)+" – "+this.fmt(info.q3),"P5 – P95   "+this.fmt(info.low)+" – "+this.fmt(info.high),
        "最小 / 最大   "+info.values[0][0]+" / "+info.values.at(-1)[0]].join("\n")});
      if(info.values.length>1){
        const first=a.findIndex(v=>v>max*.0025),last=a.findLastIndex(v=>v>max*.0025);
        if(first>=0){
          g.beginPath();
          for(let j=first;j<=last;j++){
            const px=mid+sign*reach*a[j]/max,py=bottom-(bottom-top)*j/(a.length-1);
            if(j===first)g.moveTo(px,py);else g.lineTo(px,py);
          }
          g.save();g.strokeStyle=c;g.lineWidth=2.1;g.shadowColor=c+"90";g.shadowBlur=9;g.stroke();g.restore();
          g.lineTo(mid,bottom-(bottom-top)*last/(a.length-1));g.lineTo(mid,bottom-(bottom-top)*first/(a.length-1));g.closePath();
          const grad=g.createLinearGradient(mid,0,mid+sign*reach,0);
          grad.addColorStop(0,c+"30");grad.addColorStop(1,c+"83");g.fillStyle=grad;g.fill();
        }
      }
      const bx=mid+sign*(small?6:8),bw=small?7:10;
      this.line({x:bx,y:pos(info.low)},{x:bx,y:pos(info.high)},c,1.5);
      for(const v of [info.high,info.low])this.line({x:bx-4,y:pos(v)},{x:bx+4,y:pos(v)},c,1.6);
      const boxHeight=Math.max(2,pos(info.q1)-pos(info.q3));
      this.box(bx-bw/2,pos(info.q3),bw,boxHeight,1,c+"a5");
      g.strokeStyle=c;g.lineWidth=1.4;g.strokeRect(bx-bw/2,pos(info.q3),bw,boxHeight);
      const label=String(this.fmt(info.mid));
      const labelSize=fontSize;
      g.font="700 "+labelSize+"px Segoe UI";
      const labelW=Math.ceil(g.measureText(label).width)+10;
      const labelH=Math.max(20,labelSize+8);
      const preferredX=bx+sign*(labelW/2+7);
      const labelX=this.fullscreen&&sign<0 ? Math.max(preferredX,axisX+5+labelW/2) : preferredX;
      const medianY=pos(info.mid);
      const labelY=labelX>preferredX && labelX+labelW/2>bx-6 ? medianY-labelH/2-7 : medianY;
      this.box(labelX-labelW/2,labelY-labelH/2,labelW,labelH,5,isDark()?"#0b1b30ed":"#fffffff5");
      this.text(label,labelX,labelY,labelSize,c,"center",700);
      this.dot({x:bx,y:medianY},4.5,"white",c,1.8);
    }
  }
  bar(title,part,x,y,w,h){
    const [a,b]=part.n,total=a+b,ratio=total?a/total:0;
    const p=Math.round(ratio*1000);
    const pct=[(p/10).toFixed(1)+"%",((1000-p)/10).toFixed(1)+"%"];
    const fontSize=this.fullscreen ? Math.min(dashboardLabelSize(this.el),Math.max(14,Math.floor(w/15))) :
      w<320 ? 12 : plotLabelSize(this.w);
    const left=x+fontSize*4+12,width=w+x-left,barH=Math.min(h*.7,38),t=y+(h-barH)/2;
    const g=this.g;
    this.text(part.name,left-10,y+h/2,fontSize,ink(),"right");
    this.box(left,t,width,barH,5,gridColor());
    if(total){
      g.save();g.beginPath();g.roundRect(left,t,width,barH,5);g.clip();
      g.fillStyle=this.colors[1];g.fillRect(left,t,width,barH);
      g.fillStyle=this.colors[0];g.fillRect(left,t,ratio*width,barH);
      g.font="700 "+fontSize+'px "Segoe UI","Microsoft YaHei",sans-serif';
      for(const i of [0,1]){
        const span=width*(i?1-ratio:ratio);
        const requiredWidth=this.fullscreen ? g.measureText(pct[i]).width+8 : fontSize*3.5;
        if(span<requiredWidth)continue;
        this.text(pct[i],i?left+width-span/2:left+span/2,y+h/2,fontSize,isDark()?"#071c2b":"white","center",700);
      }
      g.restore();
    }else this.text("无样本",left+width/2,y+h/2,11,ink());
    this.hits.push({x,y,w,h,info:title+" · "+part.name+"　"+total.toLocaleString()+" 人"+(total?"\n"+this.names.map((name,i)=>name+"　"+part.n[i].toLocaleString()+" 人  "+pct[i]).join("\n"):"")});
  }
  getDataURL(){
    const c=document.createElement("canvas"),g=c.getContext("2d");
    c.width=this.canvas.width;c.height=this.canvas.height+148;
    g.fillStyle=panelColor();g.fillRect(0,0,c.width,c.height);
    g.drawImage(this.canvas,0,92);
    g.scale(2,2);g.font="bold 13px Microsoft YaHei";
    const labels=["未患病","患心血管疾病"];
    labels.forEach((s,i)=>{
      const x=i?this.w*.48:6;
      g.fillStyle=this.colors[i];g.fillRect(x,17,10,10);
      g.fillStyle=ink();g.fillText(s+" "+this.data.counts[i].toLocaleString()+" 人",x+16,27);
    });
    g.font="11px Microsoft YaHei";
    g.fillText((this.full?"完整范围":"主体范围")+" · 白点为中位数，箱体为四分位区间，线段为 P5–P95",5,this.h+60,this.w-8);
    return c.toDataURL();
  }
}
