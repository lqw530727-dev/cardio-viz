class Motion extends Plot {
  constructor(){
    super("chart-motion");
    this.age=55;this.trail=true;this.rows=[];
    this.names=["不吸烟 + 规律运动","不吸烟 + 久坐","吸烟 + 运动","吸烟 + 久坐"];
    $("motion-mode").onchange=()=>{this.pause();this.age=this.real?55:30;this.pause();this.update(this.rows,this.gap,this.stream,true)};
    $("age-range").oninput=e=>{this.pause();this.age=+e.target.value;this.pause();this.draw()};
    $("trail").onclick=e=>{this.trail=!this.trail;e.target.textContent=this.trail?"隐藏轨迹":"显示轨迹";this.draw()};
    $("age-play").onclick=()=>{
      if(this.frame)return this.pause();
      if(this.age>=this.last||this.age<this.first)this.age=this.first;
      const a=this.age,t=performance.now();
      const tick=now=>{
        this.age=Math.min(this.last,a+(now-t)/550);
        this.draw();
        if(this.age<this.last)this.frame=requestAnimationFrame(tick);
        else this.pause();
      };
      $("age-play").textContent="Ⅱ 暂停";this.tip.hidden=true;
      this.frame=requestAnimationFrame(tick);
    };
    this.update([]);
  }
  get real(){return $("motion-mode").value==="real"}
  pause(){
    cancelAnimationFrame(this.frame);this.frame=null;
    $("age-play").textContent=this.age>=this.last?"↻ 重播":"▷ 播放";
  }
  get sourceLabel(){
    return !this.real?"合成演示":this.stream?"含演示数据 · 单岁":this.gap?"实测分组 · ±2 岁":"实测分组 · 单岁";
  }
  update(rows,gap,stream=false,reset=false){
    const changed=rows!==this.rows||gap!==this.gap||stream!==this.stream||reset;
    this.rows=rows;this.gap=gap;this.stream=stream;this.tip.hidden=true;
    this.lastLabel=null;
    const bins=Array.from({length:4},()=>Array.from({length:36},()=>({n:0,x:0,y:0,rate:0})));
    if(this.real&&gap){
      const groupId=new Map(gap.groups.map(g=>[g.name,g.smoke*2+1-g.active]));
      for(const {age,points} of gap.frames)for(const [x,y,n,rate,name] of points){
        const b=bins[groupId.get(name)]?.[age-30];
        if(b&&n>0)Object.assign(b,{x,y,n,rate});
      }
    }else if(this.real){
      for(const r of rows){
        const b=bins[r.smoke*2+1-r.active]?.[Math.round(r.age_years)-30];
        if(b){b.x+=r.ap_hi;b.y+=r.bmi;b.n++;b.rate+=r.cardio*100}
      }
      for(const group of bins)for(const b of group)if(b.n){b.x/=b.n;b.y/=b.n;b.rate/=b.n}
    } else {
      // Schematic motion only. These synthetic values never feed population statistics.
      bins.forEach((group,i)=>group.forEach((b,j)=>{
        const t=j/35;
        b.x=[112,120,122,125][i]+[8,16,20,29][i]*(.73*t+.27*t*t);
        b.y=[22.3,24.3,25.1,25.9][i]+[1.6,2.8,3.4,5.2][i]*(.13*t+.87*t**2.75);
        b.n=Math.round([1960,1340,990,2450][i]*(.76+.4*Math.sin(t*2.2)));
        b.rate=[9,14,23,30][i]+t*[17,26,33,54][i];
      }));
    }
    this.bins=bins;
    const all=bins.flat().filter(b=>b.n);
    this.maxN=Math.max(1,...all.map(b=>b.n));
    this.bounds=(!this.real||!all.length)?[105,160,21,33]:["x","y"].flatMap(k=>{
      const values=all.map(b=>b[k]),lo=Math.min(...values),hi=Math.max(...values);
      const pad=Math.max(k==="x"?3:1,(hi-lo)*.14);
      return [Math.floor(lo-pad),Math.ceil(hi+pad)];
    });
    const years=bins[0].map((_,i)=>i+30).filter(a=>bins.some(group=>group[a-30].n));
    this.first=years[0]??30;this.last=years.at(-1)??65;
    if(changed&&!stream){
      if(this.frame)this.pause();
      if(years.length&&!years.includes(Math.floor(this.age)))this.age=years.reduce((a,b)=>Math.abs(b-this.age)<Math.abs(a-this.age)?b:a);
    }
    $("age-play").disabled=years.length<2;
    if(!this.frame)this.pause();
    $("motion-note").textContent=!this.real?"合成演示 · 轨迹、人数与患病率为模拟值，不随筛选改变。":
      (this.gap?"前后各 2 岁的滑动窗口，窗口总人数不足 5 人时留空。":"按单岁四舍五入分组。")+
      (years.length?"有数据的年龄范围 "+this.first+"–"+this.last+" 岁，缺失年龄不连线。":"当前筛选范围内暂无可展示分组。")+
      "久坐指未规律运动。不同年龄为分组对比，不是个人随访。";
    this.draw();
  }
  draw() {
    if(!this.bins)return;
    this.clear();
    const {g,w,h,age,real}=this,small=w<680;
    const colors=isDark()?["#19d4e6","#f4c75b","#ff893d","#fa526f"]:["#0499b3","#c49213","#e56613","#dd3356"];
    const [x1,x2,y1,y2]=this.bounds;
    const top=small?80:60,bottom=h-57,left=small?44:68,right=w-(small?22:46);
    const pos=b=>({x:left+(b.x-x1)/(x2-x1)*(right-left),y:bottom-(b.y-y1)/(y2-y1)*(bottom-top)});
    const yr=Math.floor(age);
    $("age-label").textContent=yr+" 岁";$("age-range").value=yr;
    $("age-range").style.setProperty("--fill",(age-30)/.35+"%");
    this.text(yr+"岁",w/2,h/2,Math.min(w*.17,122),isDark()?"#b4d6fb1f":"#18498015","center",800);
    const nx=small?4:(real?10:11);
    for(let i=0;i<=nx;i++){
      const x=left+i/nx*(right-left);
      this.line({x,y:top},{x,y:bottom});
      this.text(+(x1+i/nx*(x2-x1)).toFixed(1),x,bottom+16);
    }
    for(let i=0;i<=6;i++){
      const y=bottom-i/6*(bottom-top);
      this.line({x:left,y},{x:right,y});
      this.text(+(y1+i/6*(y2-y1)).toFixed(1),left-8,y,11,ink(),"right");
    }
    this.text("平均 BMI",left,top-15,11,ink(),"left");
    this.text("平均收缩压 (mmHg)",w/2,h-12,12);
    this.text(this.sourceLabel,right,top-15,11,ink(),"right");
    const j=yr-30,frac=age-yr;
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
      const lx=small?w*(i%2+.5)/2-57:w/2-265+i*146,ly=small?12+22*Math.floor(i/2):18;
      this.dot({x:lx,y:ly},4.5,color);this.text(this.names[i],lx+11,ly,small?10:12,ink(),"left",600);
      if(this.trail)for(let k=0;k<j;k++){
        if(!group[k].n||!group[k+1].n)continue;
        const p=pos(group[k]),q=pos(group[k+1]);
        g.globalAlpha=.17+.63*(k+1)/Math.max(1,j);
        this.line(p,q,color,real?1.4:4);this.dot(p,k%5?1.6:3.8,color);g.globalAlpha=1;
        if(!real&&!small&&i===3&&k%5===0&&k<j-2)yearTicks.push({t:30+k,x:p.x,y:p.y-13});
      }
      if(!b.n)return;
      const move=next?.n?{x:b.x+(next.x-b.x)*frac,y:b.y+(next.y-b.y)*frac}:b;
      const p=pos(move),r=Math.max(2,Math.sqrt(b.n/this.maxN)*Math.min(w*.033,37));
      if(this.trail)this.line(pos(b),p,color,3);
      this.points.push({...p,r,i,color,info:`${this.names[i]} · ${yr} 岁\n平均收缩压   ${b.x.toFixed(1)} mmHg\n平均 BMI   ${b.y.toFixed(2)}\n样本   ${b.n.toLocaleString()} 人\n患病率   ${b.rate.toFixed(1)}%\n${this.sourceLabel}`});
    });
    for(const tick of yearTicks){
      if(this.points.every(p=>Math.hypot(tick.x-p.x,tick.y-p.y)>p.r+14))this.text(tick.t,tick.x,tick.y,10);
    }
    if(!this.points.length)this.text(yr+" 岁暂无匹配样本",w/2,h*.69,14);
    for(const p of this.points.sort((a,b)=>b.r-a.r)){
      const {x,y,r,color,i}=p;
      const grad=g.createRadialGradient(x-r*.3,y-r*.4,0,x,y,r);
      grad.addColorStop(0,color+"e6");grad.addColorStop(1,color+"7d");
      g.shadowBlur=14;g.shadowColor=color+"88";this.dot(p,r,grad,color,2);g.shadowBlur=0;
      if(!small&&!real){
        const side=x+r+120<right?1:-1;
        if(i===2)this.text(this.names[i],x-6,y-r-16,13,ink(),"right",700);
        else if(i===1)this.text(this.names[i],x+4,y+r+16,13,ink(),"left",700);
        else this.text(this.names[i],x+side*(r+9),y+(i===0?8:0),13,ink(),side>0?"left":"right",700);
      }
    }
  }
}
