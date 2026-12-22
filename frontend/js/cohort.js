/* 原导出接口包含全量 BMI、风险分与生活方式。仅在本页内存中分析明细。 */
const Cohort = (() => {
  const ages = ["<40岁","40-49岁","50-54岁","55-59岁","60岁及以上"];
  const levels = ["正常","正常高值","1级高血压","2级高血压","3级高血压"];
  const chol = ["正常","偏高","很高"];
  const systolicRanges = ["<120", "120–139", "140–159", "160–179", "≥180"];
  const highRiskScore = 65;
  const displayLimit = 1200;
  const sampleSeed = 42;
  const fields = "age_years gender height weight ap_hi ap_lo cholesterol gluc smoke alco active cardio".split(" ");
  const ageBin = a => a<40?0:a<50?1:a<55?2:a<60?3:4;
  const systolicBin = s => s<120?0:s<140?1:s<160?2:s<180?3:4;
  const round = (n,d=2) => Number(n.toFixed(d));
  const clamp = (n,a,b) => Math.max(a,Math.min(b,n));
  const pulsePressure = row => row.ap_hi-row.ap_lo;
  let pending;
  function load(force=false) {
    if (force || !pending) {
      const promise = fetch(API_BASE + "/api/records/export/csv",{cache:"no-store"}).then(async res=>{
        if(!res.ok) throw Error("全量数据读取失败，HTTP "+res.status);
        const lines=(await res.text()).trim().split(/[\r\n]+/);
        // 系统导出为固定数值、分级及时间列，无内嵌逗号。
        if(!lines[0])return [];
        const names=lines.shift().replace(/"/g,"").split(",");
        const keys=["id",...fields,"bmi","bp_level","age_group","risk_score"];
        const indices=keys.map(k=>names.indexOf(k));
        if(indices.includes(-1)) throw Error("导出接口缺少统计字段");
        return lines.filter(Boolean).map(line=>{
          const v=line.replace(/"/g,"").split(",");
          const row={};
          for(let i=0;i<keys.length;i++){
            const name=keys[i], val=v[indices[i]];
            row[name]=name==="bp_level"||name==="age_group"?val:Number(val);
          }
          return row;
        });
      });
      pending=promise;
      promise.catch(()=>{if(pending===promise) pending=null});
    }
    return pending;
  }
  function filter(rows,params) {
    const entries=Array.from(params).filter(([k,v])=>v!==""&&!["page","page_size","sample_size","point_mode","bubble_mode","bubble_sample_size","explorer_mode","explorer_sample_size"].includes(k));
    if(!entries.length) return rows;
    return rows.filter(row=>entries.every(([k,v])=>{
      if(k==="min_age")return row.age_years>=+v;
      if(k==="max_age")return row.age_years<=+v;
      if(k==="max_age_exclusive")return row.age_years<+v;
      if(k==="min_risk_score")return row.risk_score>=+v;
      if(k==="max_risk_score")return +v===100?row.risk_score<=+v:row.risk_score<+v;
      if(k==="systolic_bin")return systolicBin(row.ap_hi)===+v;
      if(k==="min_bmi")return row.bmi>=+v;
      if(k==="max_bmi")return row.bmi<+v;
      if(k==="min_pulse_pressure")return pulsePressure(row)>=+v;
      if(k==="max_pulse_pressure")return pulsePressure(row)<+v;
      return String(row[k==="record_id"?"id":k])===v;
    }));
  }
  function summary(rows) {
    const n=rows.length;
    let disease=0,hi=0,risk=0,age=0,bmi=0,high=0;
    const dist=ages.map(()=>0), bp=levels.map(()=>0);
    for(const r of rows) {
      disease+=r.cardio; hi+=r.ap_hi; risk+=r.risk_score; age+=r.age_years; bmi+=r.bmi;
      high+=Number(r.risk_score>=highRiskScore); dist[ageBin(r.age_years)]++; bp[systolicBin(r.ap_hi)]++;
    }
    const mean=(x,d=2)=>n?round(x/n,d):null;
    return {total_count:n,disease_count:disease,disease_rate:mean(100*disease),avg_age:mean(age,1),
      avg_bmi:mean(bmi),avg_ap_hi:mean(hi,2),avg_risk:mean(risk),high_risk_count:high,
      high_risk_rate:mean(100*high),dist:dist.map(x=>mean(x*100)),bp:bp.map(x=>mean(x*100))};
  }
  // 从现有联合分布有放回抽样，再扰动连续字段。演示流保留源样本的分值作为近似。
  function generate(rows,count,senior=false,stream=false) {
    const pool=senior?rows.filter(r=>r.age_years>=60&&(!stream||r.cardio===1)):rows;
    if(!pool.length)throw Error("没有可抽样的记录，请更换人群或先导入数据");
    const noise=k=>Math.round((Math.random()+Math.random()-1)*k);
    return Array.from({length:count},(_,i)=>{
      const source=pool[Math.floor(Math.random()*pool.length)];
      const row={...source,id:-(i+1)};
      row.age_years=clamp(round(row.age_years+noise(10)/10,1),senior?60:18,100);
      row.height=clamp(row.height+noise(2),120,220);
      row.weight=clamp(round(row.weight+noise(20)/10,1),30,200);
      row.ap_lo=clamp(row.ap_lo+noise(3),40,150);
      row.ap_hi=clamp(row.ap_hi+noise(5),Math.max(70,row.ap_lo+1),240);
      row.bmi=round(row.weight/(row.height/100)**2);
      row.age_group=ages[ageBin(row.age_years)];
      const d=row.ap_lo;
      row.bp_level=levels[Math.max(systolicBin(row.ap_hi),d<80?0:d<90?1:d<100?2:d<110?3:4)];
      return row;
    });
  }
  const toCSV=rows=>[fields.join(","),...rows.map(r=>fields.map(k=>r[k]).join(","))].join("\r\n");
  function matrix(rows,systolicOnly=false) {
    const bins=Array.from({length:25},(_,i)=>({x:i%5,y:Math.floor(i/5),n:0,cases:0,rate:0,risk:0,bmi:0}));
    for(const r of rows){
      const b=bins[ageBin(r.age_years)+5*(systolicOnly?systolicBin(r.ap_hi):levels.indexOf(r.bp_level))];
      if(!b)continue;
      b.n++; b.cases+=r.cardio; b.risk+=r.risk_score; b.bmi+=r.bmi;
    }
    for(const b of bins)if(b.n){
      b.rate=round(100*b.cases/b.n);
      b.risk=round(b.risk/b.n);
      b.bmi=round(b.bmi/b.n);
    }
    return bins;
  }
  // Same stable stratum order, exact largest-remainder quotas and PRNG as the backend.
  function displaySample(rows,size) {
    if(rows.length<=size)return rows;
    const strata=new Map();
    for(const r of rows){
      const key=r.cardio*3+r.cholesterol-1;
      if(!strata.has(key))strata.set(key,[]);
      strata.get(key).push(r);
    }
    const groups=[...strata.entries()].sort((a,b)=>a[0]-b[0]).map(([,g])=>g.sort((a,b)=>a.id-b.id));
    const minimum=Number(size>=groups.length),remaining=size-minimum*groups.length;
    const capacities=groups.map(g=>g.length-minimum),denom=capacities.reduce((a,b)=>a+b,0);
    const quotas=capacities.map(cap=>minimum+Math.floor(remaining*cap/denom));
    let missing=size-quotas.reduce((a,b)=>a+b,0);
    const order=capacities.map((cap,i)=>[i,(remaining*cap)%denom]).sort((a,b)=>b[1]-a[1]||a[0]-b[0]);
    for(const [i] of order)if(missing&&quotas[i]<groups[i].length){quotas[i]++;missing--;}
    let state=sampleSeed;
    function random(){
      state=(state+0x6D2B79F5)|0;
      let t=Math.imul(state^(state>>>15),state|1);
      t^=t+Math.imul(t^(t>>>7),t|61);
      return ((t^(t>>>14))>>>0)/4294967296;
    }
    const sample=[];
    for(let k=0;k<groups.length;k++){
      const pool=groups[k],n=quotas[k];
      for(let i=0;i<n;i++){
        const j=i+Math.floor(random()*(pool.length-i));
        [pool[i],pool[j]]=[pool[j],pool[i]];
      }
      for(let i=0;i<n;i++)sample.push(pool[i]);
    }
    return sample;
  }
  function pointSet(rows,display,key,cache=new Map()){
    const limit=Math.max(1,Math.trunc(display.size)||displayLimit);
    const size=display.mode==="full"?rows.length:Math.min(rows.length,limit);
    if(!cache.has(size))cache.set(size,displaySample(rows,size));
    const sample=cache.get(size);
    const sampling={population_count:rows.length,display_count:sample.length,mode:display.mode,
      limit:display.mode==="sample"?limit:null,
      method:rows.length>sample.length?"stratified_without_replacement":"all",
      strata:rows.length>sample.length?["cardio","cholesterol"]:[],seed:rows.length>sample.length?sampleSeed:null};
    const values=key==="bubble"?sample.map(r=>[r.ap_hi,r.ap_lo,r.bmi,r.cardio,r.cholesterol,r.age_years,r.id]):
      sample.map(r=>[r.age_years,r.ap_hi,r.bmi,r.cardio,r.cholesterol,r.risk_score,r.id]);
    return {values,sampling};
  }
  function pointData(rows,displays={}){
    const cache=new Map(),defaults={mode:"sample",size:displayLimit};
    const b=pointSet(rows,displays.bubble??defaults,"bubble",cache);
    const e=pointSet(rows,displays.explorer??defaults,"scatter_3d",cache);
    return {sampling:e.sampling,point_sampling:{bubble:b.sampling,scatter_3d:e.sampling},bubble:b.values,scatter_3d:e.values};
  }
  function analytics(rows,displays) {
    const links=new Map(),groups=[Array(7).fill(0),Array(7).fill(0)];
    for(const r of rows) {
      const a=groups[r.cardio];
      a[0]+=r.age_years; a[1]+=r.bmi; a[2]+=r.ap_hi; a[3]+=r.ap_lo; a[4]+=r.cholesterol; a[5]+=r.gluc; a[6]++;
      const path=[r.gender===1?"女性":"男性",r.smoke?"吸烟":"不吸烟","胆固醇"+chol[r.cholesterol-1],r.active?"规律运动":"缺乏运动",r.cardio?"患心血管疾病":"未患病"];
      for(let i=1;i<path.length;i++){
        const k=path[i-1]+"|"+path[i]; links.set(k,(links.get(k)||0)+1);
      }
    }
    const mean=g=>g.slice(0,6).map(v=>g[6]?round(v/g[6]):null);
    return {
      overview:summary(rows),
      ...pointData(rows,displays),
      radar:{indicators:["年龄 (岁)","BMI","收缩压","舒张压","胆固醇","血糖"].map((name,i)=>({name,max:[75,40,180,110,3,3][i]})),healthy:mean(groups[0]),disease:mean(groups[1])},
      heatmap:{x_labels:ages,y_labels:levels,data:matrix(rows).filter(b=>b.n).map(b=>[b.x,b.y,b.rate,b.n,b.bmi])},
      sankey:{nodes:[...new Set([...links.keys()].flatMap(k=>k.split("|")))].map(name=>({name})),
        links:Array.from(links,([k,value])=>({source:k.split("|")[0],target:k.split("|")[1],value}))}
    };
  }
  return {ages,levels,chol,systolicRanges,fields,load,invalidate(){pending=null},filter,summary,generate,toCSV,analytics,matrix,
    highRiskScore,displayLimit,pointSet,pointData,clamp,round};
})();
