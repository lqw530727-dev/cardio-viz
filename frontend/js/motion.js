class Motion extends Plot {
  constructor(){
    super("chart-motion");
    this.age=55;this.trail=true;
    this.names=["不吸烟 + 规律运动","不吸烟 + 久坐","吸烟 + 运动","吸烟 + 久坐"];
    $("motion-mode").onchange=()=>{
      this.pause();this.age=this.real?55:30;this.update(this.rows,this.gap,this.stream);
    };
    $("age-range").oninput=e=>{
      const next=+e.target.value;
      this.pause();this.tip.hidden=true;
      this.seek(next);
    };
    $("trail").onclick=e=>{
      this.trail=!this.trail;e.target.textContent=this.trail?"隐藏轨迹":"显示轨迹";this.draw();
    };
    $("age-play").onclick=()=>{
      if(this.frame)return this.pause();
      if(this.years.length<2)return;
      if(this.index===this.years.length-1)this.seek(0);
      this.tip.hidden=true;
      const from=this.index,start=performance.now();
      const tick=now=>{
        const position=Math.min(this.years.length-1,from+(now-start)/550);
        this.tip.hidden=true;this.seek(position);
        if(position<this.years.length-1)this.frame=requestAnimationFrame(tick);
        else this.pause();
      };
      $("age-play").textContent="Ⅱ 暂停";
      this.frame=requestAnimationFrame(tick);
    };
    this.update([]);
  }
  get real(){return $("motion-mode").value==="real"}
  pause(){
    cancelAnimationFrame(this.frame);this.frame=null;this.frac=0;
    $("age-play").textContent=this.years?.length>1&&this.index===this.years.length-1?"↻ 重播":"▷ 播放";
    if(this.bins)this.draw();
  }
  seek(pos){
    this.index=Math.floor(pos);
    const year=this.years[this.index];
    this.age=year??this.age;
    this.frac=this.years[this.index+1]===year+1?pos-this.index:0;
    if(!this.frame)$("age-play").textContent=this.years.length>1&&this.index===this.years.length-1?"↻ 重播":"▷ 播放";
    this.draw();
  }
  get sourceLabel(){
    return !this.real?"合成演示":this.stream?"含演示数据 · 单岁":this.gap?"实测分组 · ±2 岁":"实测分组 · 单岁";
  }
  update(rows,gap,stream=false){
    const wasPlaying=!!this.frame;
    const previous=this.years?.join();
    this.rows=rows;this.gap=gap;this.stream=stream;this.tip.hidden=true;
    this.lastLabel=null;
    const frames=new Map();
    const at=age=>{
      if(!frames.has(age))frames.set(age,Array.from({length:4},()=>({n:0,x:0,y:0,rate:0})));
      return frames.get(age);
    };
    if(this.real&&gap){
      const groups=new Map(gap.groups.map(g=>[g.name,g.smoke*2+1-g.active]));
      for(const {age,points} of gap.frames)for(const [x,y,n,rate,name] of points){
        if(n>0&&groups.has(name))Object.assign(at(+age)[groups.get(name)],{x,y,n,rate});
      }
    }else if(this.real){
      for(const r of rows){
        const b=at(Math.round(r.age_years))[r.smoke*2+1-r.active];
        b.x+=r.ap_hi;b.y+=r.bmi;b.n++;b.rate+=r.cardio*100;
      }
      for(const frame of frames.values())for(const b of frame)if(b.n){b.x/=b.n;b.y/=b.n;b.rate/=b.n}
    }else{
      for(let age=30;age<=65;age++)at(age).forEach((b,i)=>{
        const t=(age-30)/35;
        b.x=[112,120,122,125][i]+[8,16,20,29][i]*(.73*t+.27*t*t);
        b.y=[22.3,24.3,25.1,25.9][i]+[1.6,2.8,3.4,5.2][i]*(.13*t+.87*t**2.75);
        b.n=Math.round([1960,1340,990,2450][i]*(.76+.4*Math.sin(t*2.2)));
        b.rate=[9,14,23,30][i]+t*[17,26,33,54][i];
      });
    }
    const years=this.years=[...frames.keys()].sort((a,b)=>a-b);
    this.bins=this.names.map((_,i)=>years.map(y=>frames.get(y)[i]));
    const all=this.bins.flat().filter(b=>b.n);
    this.maxN=Math.max(1,...all.map(b=>b.n));
    this.bounds=(!this.real||!all.length)?[105,160,21,33]:["x","y"].flatMap(k=>{
      const values=all.map(b=>b[k]),lo=Math.min(...values),hi=Math.max(...values);
      const pad=Math.max(k==="x"?1.8:.55,(hi-lo)*.14);
      return [Math.floor(lo-pad),Math.ceil(hi+pad)];
    });
    const range=$("age-range");
    range.max=Math.max(0,years.length-1);
    range.disabled=$("age-play").disabled=years.length<2;
    const span=years.length>1?years[0]+"–"+years.at(-1):years[0];
    $("motion-note").textContent=!years.length?"当前筛选范围内暂无可展示分组":
      !this.real?"合成演示 · "+span+" 岁，轨迹、人数与患病率为模拟值，不随筛选改变。":
      (stream?"含演示数据 · ":"")+(gap?"前后各 2 岁的滑动窗口，至少 5 人。":"按单岁四舍五入分组。")+
      "有效年龄 "+span+" 岁，共 "+years.length+" 帧，跳过缺年。久坐指未规律运动，各年龄为人群对比，非个人随访。";
    if(wasPlaying&&previous!==years.join()){cancelAnimationFrame(this.frame);this.frame=null}
    const nearest=years.reduce((a,b)=>Math.abs(b-this.age)<Math.abs(a-this.age)?b:a,years[0]);
    this.tickKey=null;
    this.seek(Math.max(0,years.indexOf(nearest)));
  }
  controls(){
    const {years,index,age}=this,range=$("age-range"),label=$("age-label"),last=years.length-1;
    label.textContent=years.length?age+" 岁":"—";
    range.value=index;
    range.setAttribute("aria-valuetext",label.textContent);
    range.style.setProperty("--fill",(last>0?index/last*100:0)+"%");
    const count=Math.min(years.length,8,Math.max(2,Math.floor(range.clientWidth/34)));
    const key=years.join()+"/"+count;
    if(this.tickKey===key)return;
    this.tickKey=key;
    $("age-ticks").replaceChildren(...Array.from({length:count},(_,i)=>{
      const idx=count===1?0:Math.round(i*last/(count-1));
      const tick=document.createElement("span");tick.textContent=years[idx];
      tick.style.left=(last>0?idx/last*100:0)+"%";return tick;
    }));
  }

  draw() {
    if(!this.bins)return;
    this.clear();
    const {g,w,h,age,real}=this,small=w<680;
    const colors=isDark()?["#19d4e6","#f4c75b","#ff893d","#fa526f"]:["#007e99","#aa8000","#df550c","#ce174a"];
    const [x1,x2,y1,y2]=this.bounds;
    const fontSize=dashboardLabelSize(this.el);
    const twoLegendRows=small || (this.fullscreen && w<fontSize*43);
    const top=twoLegendRows?80:60,bottom=h-(this.fullscreen?76:62),left=Math.max(small?48:68,fontSize*3),right=w-(small?22:46);
    const tickOffset=this.fullscreen?fontSize+6:18;
    const pos=b=>({x:left+(b.x-x1)/(x2-x1)*(right-left),y:bottom-(b.y-y1)/(y2-y1)*(bottom-top)});
    this.controls();
    if(!this.years.length){
      this.text("当前筛选范围内暂无可展示分组",w/2,h/2,14);
      $("motion-groups").replaceChildren();return;
    }
    const yr=age;
    g.lineJoin=g.lineCap="round";
    this.text(yr+"岁",w/2,h/2,Math.min(w*.17,122),isDark()?"#b4d6fb1f":"#18498015","center",800);
    const nx=small?4:(real?10:11);
    for(let i=0;i<=nx;i++){
      const x=left+i/nx*(right-left);
      this.line({x,y:top},{x,y:bottom});
      this.text(+(x1+i/nx*(x2-x1)).toFixed(1),x,bottom+tickOffset,fontSize);
    }
    for(let i=0;i<=6;i++){
      const y=bottom-i/6*(bottom-top);
      this.line({x:left,y},{x:right,y});
      this.text(+(y1+i/6*(y2-y1)).toFixed(1),left-8,y,fontSize,ink(),"right");
    }
    this.text("平均 BMI",left,top-16,fontSize,ink(),"left");
    this.text("平均收缩压 (mmHg)",w/2,h-13,fontSize);
    this.text(this.sourceLabel,right,top-16,fontSize,ink(),"right");
    const j=this.index,frac=this.frac;
    if(this.lastLabel!==yr){
      this.lastLabel=yr;
      $("motion-groups").replaceChildren(...this.names.map((name,i)=>{
        const box=document.createElement("div"),title=document.createElement("span"),value=document.createElement("b");
        box.style.setProperty("--group",colors[i]);title.textContent=name;
        const b=this.bins[i][j];
        value.textContent=b.n?b.n.toLocaleString()+" 人 · 患病率 "+b.rate.toFixed(1)+"%":"暂无样本";
        box.append(title,value);return box;
      }));
    }
    const yearTicks=[];
    this.bins.forEach((group,i)=>{
      const color=colors[i],b=group[j],next=group[j+1];
      const gap=fontSize*11;
      const columns=twoLegendRows?2:4;
      const lx=this.fullscreen ? 8+w*(i%columns)/columns :
        small ? w*(i%2+.5)/2-60 : w/2-1.85*gap+i*gap;
      const ly=twoLegendRows ? 14+24*Math.floor(i/2) : 18;
      this.dot({x:lx,y:ly},4.5,color);
      this.text(this.names[i],lx+11,ly,small&&!this.fullscreen?12:fontSize,ink(),"left",600);
      if(this.trail)for(let k=0;k<j;k++){
        if(!group[k].n||!group[k+1].n)continue;
        if(this.years[k+1]!==this.years[k]+1)continue;
        const p=pos(group[k]),q=pos(group[k+1]);
        g.globalAlpha=.58+.40*(k+1)/Math.max(1,j);
        this.line(p,q,color,this.fullscreen?5.6:4.6);
        const key=this.years[k]%5===0||!group[k-1]?.n;
        this.dot(p,key?4.1:1.8,color,key?panelColor():null,1);g.globalAlpha=1;
        if(!real&&!small&&i===3&&k%5===0&&k<j-2)yearTicks.push({t:30+k,x:p.x,y:p.y-13});
      }
      if(!b.n)return;
      const move=next?.n?{x:b.x+(next.x-b.x)*frac,y:b.y+(next.y-b.y)*frac}:b;
      const p=pos(move),r=Math.max(4,Math.sqrt(b.n/this.maxN)*Math.min(w*.033,37));
      if(this.trail)this.line(pos(b),p,color,this.fullscreen?5.6:4.6);
      this.points.push({...p,r,i,color,info:`${this.names[i]} · ${yr} 岁\n平均收缩压   ${b.x.toFixed(1)} mmHg\n平均 BMI   ${b.y.toFixed(2)}\n样本   ${b.n.toLocaleString()} 人\n患病率   ${b.rate.toFixed(1)}%\n${this.sourceLabel}`});
    });
    for(const tick of yearTicks){
      if(this.points.every(p=>Math.hypot(tick.x-p.x,tick.y-p.y)>p.r+14))this.text(tick.t,tick.x,tick.y,this.fullscreen?fontSize-4:10);
    }
    if(!this.points.length)this.text(yr+" 岁暂无匹配样本",w/2,h*.69,14);
    for(const p of this.points.sort((a,b)=>b.r-a.r)){
      const {x,y,r,color,i}=p;
      const grad=g.createRadialGradient(x-r*.3,y-r*.4,0,x,y,r);
      grad.addColorStop(0,color+"e6");grad.addColorStop(1,color+"7d");
      g.shadowBlur=14;g.shadowColor=color+"88";this.dot(p,r,grad,color,2.3);g.shadowBlur=0;this.dot(p,1.8,"#fff");
      if(!small&&!real){
        const side=x+r+120<right?1:-1;
        const labelSize=this.fullscreen?fontSize-2:13;
        if(i===2)this.text(this.names[i],x-6,y-r-16,labelSize,ink(),"right",700);
        else if(i===1)this.text(this.names[i],x+4,y+r+16,labelSize,ink(),"left",700);
        else this.text(this.names[i],x+side*(r+9),y+(i===0?8:0),labelSize,ink(),side>0?"left":"right",700);
      }
    }
  }
}
