const pCharts = {gauge:echarts.init($("chart-gauge")),shap:echarts.init($("chart-shap")),radar:echarts.init($("chart-user-radar"))};
const inputs = {age_years:"age",gender:"gender",height:"height",weight:"weight",ap_hi:"ap-hi",ap_lo:"ap-lo",cholesterol:"chol",gluc:"gluc",smoke:"smoke",alco:"alco",active:"active"};
const preset = {low:[34,1,165,56,112,72,1,1,0,0,1],high:[58,2,172,90,156,96,2,2,1,0,0]};
const form=$("predict-form");
let base,baseline,current,cohort,simulation=false,example=false,revision=0,timer,search=0,planning=false;
let resultReady=false,plans=[],simResult=null,pdfBusy=false,cohortVersion=0;
function syncActions(){
  const valid=!!baseline&&resultReady&&!planning;
  $("predict-pdf").disabled=!valid||pdfBusy;
  $("compare-plans").hidden=!simulation;
  updateAdvisor(valid);
}
function resultPayload(){
  return {patient:base,prediction:baseline,simulation:simResult,counterfactuals:plans};
}
$("predict-pdf").onclick=async()=>{
  const button=$("predict-pdf");
  if(button.disabled)return;
  pdfBusy=true;syncActions();button.textContent="正在生成 PDF…";
  try{
    const title=simulation?"干预模拟":"基础评估";
    const parameters=simResult?readSimulation():base;
    const label=title+" · "+parameters.weight+" kg · "+parameters.ap_hi+"/"+parameters.ap_lo+" mmHg · 胆固醇 "+parameters.cholesterol+" 级 · 血糖 "+parameters.gluc+" 级";
    const charts=[chartImage(label+" · 风险仪表盘",pCharts.gauge),
       chartImage(title+" · SHAP 贡献",pCharts.shap),
       chartImage(title+" · 个体与群体画像",pCharts.radar)];
    await exportPdf("predict",{...resultPayload(),charts},"CardioViz_风险评估.pdf");
  }catch(e){showToast("导出失败，"+e.message,"error")}
  finally{pdfBusy=false;button.textContent="导出评估 PDF";syncActions()}
};
const signed=n=>(n>0?"+":"")+Number(n.toFixed(2));
const pct=n=>Number(n).toFixed(2)+"%";
function inputValues(){
  return Object.fromEntries(Object.entries(inputs).map(([k,id])=>[k,+$("p-"+id).value]));
}
function updateBmi(){
  const p=inputValues();
  $("bmi-live").textContent="BMI "+(p.height&&p.weight?(p.weight/(p.height/100)**2).toFixed(1):"—")+" kg/m²";
}
async function predict(p,save=false){
  return apiFetch("/api/predict",jsonBody({...p,save_to_db:save}));
}
async function loadCohort(){
  const id=++cohortVersion;
  try{
    const data=await apiFetch("/api/analytics/dashboard?sample_size=100");
    if(id!==cohortVersion)return;
    cohort=data.overview.total_count?data.radar:null;
    $("chart-user-radar").previousElementSibling.querySelector(".chart-meta").textContent=cohort?"对照全库健康与患病群体均值":"暂无可比较的群体数据";
    if(current)renderRadar(current);
  }catch{
    if(id!==cohortVersion)return;
    cohort=null;
    $("chart-user-radar").previousElementSibling.querySelector(".chart-meta").textContent="暂未获得人群均值";
    if(current)renderRadar(current);
  }
}
async function runPrediction(asExample=false,save=false){
  if(!form.reportValidity())return;
  const p=inputValues();
  if(p.ap_hi<=p.ap_lo)return showToast("收缩压必须高于舒张压","error");
  const seq=++revision;
  resultReady=false;simResult=null;plans=[];resetConversation();syncActions();
  $("saved-tip").textContent="原模型评估中…";
  $("btn-preset-low").disabled=$("btn-preset-high").disabled=save;
  const button=$("btn-predict");button.disabled=true;button.textContent="正在评估…";
  $("sim-mode").disabled=true;
  try{
    const res=await predict(p,save);
    if(seq!==revision)return;
    base=p;baseline=res;example=asExample;
    renderResult(res);
    resultReady=JSON.stringify(p)===JSON.stringify(inputValues());syncActions();
    if(res.saved_record_id) {
      $("p-save-db").checked=false;
      showToast("已保存记录 #"+res.saved_record_id,"success");
    }
    if(JSON.stringify(p)!==JSON.stringify(inputValues()))$("saved-tip").textContent="表单已改变，当前显示上次评估。";
  }catch(e){
    $("saved-tip").textContent="未能获取新结果，请检查后台服务后重试";
    showToast("预测失败："+e.message,"error");
  }finally{
    if(seq===revision){$("btn-preset-low").disabled=$("btn-preset-high").disabled=false;button.disabled=false;button.textContent="开始风险预测";$("sim-mode").disabled=false}
  }
}
function choosePreset(key){
  if(simulation)setMode(false);
  Object.values(inputs).forEach((id,i)=>$("p-"+id).value=preset[key][i]);
  $("p-save-db").checked=false;updateBmi();runPrediction(true);
}
function renderGauge(res) {
  const prob=res.risk_probability,orig=(simResult?.baseline||baseline).risk_probability;
  const color=prob<35?"#10a985":prob<65?"#d28c23":"#e8596e";
  const arc={type:"gauge",min:0,max:100,startAngle:180,endAngle:0,radius:"88%",center:["50%","71%"],
    axisTick:{show:false},splitLine:{show:false},axisLabel:{show:false},title:{show:false},detail:{show:false},
    axisLine:{lineStyle:{width:15,color:[[.35,"#20b894"],[.65,"#efbd52"],[1,"#ee6275"]]}},
    animationDurationUpdate:400};
  pCharts.gauge.setOption({
    series:[{...arc,axisLine:{show:false},pointer:{show:simulation,width:6,length:"95%",itemStyle:{color:"#91a2b7",opacity:.6}},data:[{value:orig}]},
      {...arc,pointer:{length:"87%",width:5,itemStyle:{color:ink()}},anchor:{show:true,size:11,itemStyle:{color:ink()}},
        detail:{show:true,offsetCenter:[0,"29%"],formatter:v=>pct(v),fontSize:24,fontWeight:800,color,valueAnimation:true},data:[{value:prob}]}]
  });
  const diff=simResult?.risk_delta??prob-orig;
  $("gauge-delta").textContent=simulation?`灰针为原始风险 ${pct(orig)} · ${baseline.risk_level} → ${res.risk_level}　${diff<0?"↓":diff>0?"↑":"="} ${Math.abs(diff).toFixed(2)} 个百分点`:"低风险 < 35%　·　中风险 35% 至 < 65%　·　高风险 ≥ 65%";
  $("gauge-delta").className=diff>0?"rise":"";
  if(simulation){
    $("benefit").textContent=`模型风险　${pct(orig)}  →  ${pct(prob)}　　 ${diff<0?"↓ 下降 "+(-diff).toFixed(2)+" 个百分点":diff>0?"↑ 上升 "+diff.toFixed(2)+" 个百分点":"与基线相同"}`;
    $("benefit").className="notice"+(diff>0?" rise":"");
  }
}
function renderShap(res) {
  const items=simResult?.shap_comparison?.map(c=>({...c,shap_value:c.simulated_shap,value:c.simulated_value}))||res.shap_contributions;
  const ref=new Map(baseline.shap_contributions.map(i=>[i.feature,i.shap_value]));
  const values=items.map(i=>i.shap_value);
  const max=Math.max(.01,...values.map(Math.abs),...Array.from(ref.values(),Math.abs))*1.12;
  const isLocked=i=>i.mutable===false||(i.mutable==null&&["age_years","gender","height"].includes(i.feature));
  const compact=$("chart-shap").clientWidth<410;
  const label=i=>(simulation&&isLocked(i)?"🔒 ":"")+i.label.replace(/（.*?）/,"").replace("体质指数 BMI","BMI")+(compact?"":"  "+i.value);
  const compare=items.map(i=>ref.has(i.feature)?i.baseline_shap??ref.get(i.feature):null);
  const series=[
    {type:"bar",barWidth:13,barGap:"-100%",z:2,data:items.map(i=>({
      value:i.shap_value,itemStyle:{color:i.shap_value>=0?"#f26878":"#18b38c",borderRadius:i.shap_value>=0?[0,4,4,0]:[4,0,0,4]},
      label:{position:i.shap_value>=0?"right":"left"}})),
      label:{show:true,color:ink(),fontWeight:700,fontSize:10,formatter:p=>(p.value>0?"+":"")+p.value.toFixed(3)},
      markLine:{symbol:"none",silent:true,label:{show:false},lineStyle:{type:"solid",color:ink(),opacity:.65},data:[{xAxis:0}]}},
    {type:"bar",z:4,silent:true,barWidth:13,data:simulation?compare:[],
      itemStyle:{color:"transparent",borderColor:"#8098ad",borderType:"dashed",borderWidth:1.3}}
  ];
  pCharts.shap.setOption({
    animationDurationUpdate:340,grid:{left:compact?106:150,right:41,top:8,bottom:32},
    tooltip:{confine:true,trigger:"axis",formatter:p=>{
      const i=items[p[0].dataIndex];
      return i.label+" · "+i.value+"<br>SHAP　"+i.shap_value+(simulation?"<br>原始贡献　"+(ref.get(i.feature)??"未列入前列")+(ref.has(i.feature)&&i.shap_delta!=null?"<br>贡献变化　"+signed(i.shap_delta):""):"");
    }},
    xAxis:{type:"value",min:-max,max,interval:max/2,axisLabel:{color:ink(),fontSize:10,formatter:v=>+v.toFixed(2)},splitLine:{lineStyle:{color:gridColor()}}},
    yAxis:{type:"category",inverse:true,data:items.map(label),axisLine:{show:false},axisTick:{show:false},
      axisLabel:{align:"left",margin:compact?102:145,interval:0,color:ink(),fontSize:11}},
    series
  });
}
function renderRadar(res) {
  const indicators=cohort?.indicators||["年龄","BMI","收缩压","舒张压","胆固醇","血糖"].map((name,i)=>({name,max:[75,40,180,110,3,3][i]}));
  const data=[["当前个体",res.radar_profile,"#13ab96"]];
  if(cohort?.healthy[0]>0)data.push(["未患病均值",cohort.healthy,"#349eda"]);
  if(cohort?.disease[0]>0)data.push(["患病均值",cohort.disease,"#ef7286"]);
  pCharts.radar.setOption({
    tooltip:{},legend:{top:4,itemWidth:15,textStyle:{color:ink(),fontSize:11}},
    radar:{radius:"60%",center:["50%","56%"],indicator:indicators.map((a,i)=>({...a,max:Math.max(a.max,res.radar_profile[i])})),
      axisName:{color:ink(),fontSize:11},splitArea:{areaStyle:{color:[gridColor(),"transparent"]}},splitLine:{lineStyle:{color:gridColor()}}},
    series:[{type:"radar",data:data.map(([name,value,color],i)=>({name,value,lineStyle:{color,width:2,type:i?"dashed":"solid"},itemStyle:{color},areaStyle:{color,opacity:i?0:.18}}))}]
  },true);
}
function renderResult(res) {
  current=res;
  const dm=res.derived_metrics;
  $("res-level").textContent=res.risk_level;$("res-bp").textContent=dm.bp_level;
  $("res-bmi").textContent=dm.bmi+" · "+dm.bmi_status;$("res-pp").textContent=dm.pulse_pressure+" mmHg";
  $("saved-tip").textContent=simulation?"实时试算 · 模拟结果不入库":res.saved_record_id?"已保存记录 #"+res.saved_record_id:example?"示例数据 · 原模型实时评估，未入库":"本次试算未入库";
  renderGauge(res);renderShap(res);renderRadar(res);
  $("advice-list").replaceChildren(...res.advice.map(s=>{const li=document.createElement("li");li.textContent=s;return li}));
}
function setMode(on){
  stopPlan();clearTimeout(timer);simRequest?.abort();revision++;
  simResult=null;plans=[];resetConversation();
  simulation=on;
  $("sim-mode").setAttribute("aria-pressed",on);$("base-mode").setAttribute("aria-pressed",!on);
  document.querySelector(".predict-form-card").hidden=on;
  for(const id of ["benefit","sim-controls","sim-reset","baseline-key","sim-tools"])$(id).hidden=!on;
  $("result-heading").textContent=on?"实时风险对比":"风险预测结果";
  document.querySelector(".advice-card").hidden=on;
  if(on)initSimulation();
  resizePrediction();
  if(baseline)renderResult(baseline);
  resultReady=!!baseline&&(on||JSON.stringify(inputValues())===JSON.stringify(base));syncActions();
}
function resizePrediction(){
  Object.values(pCharts).forEach(chart=>chart.resize());
  if(current)renderShap(current);
}
$("sim-mode").onclick=async()=>{
  if(simulation)return;
  if(!resultReady||!base||JSON.stringify(inputValues())!==JSON.stringify(base))await runPrediction();
  if(resultReady&&base&&JSON.stringify(inputValues())===JSON.stringify(base))setMode(true);
};
$("base-mode").onclick=()=>{if(simulation)setMode(false)};
$("sim-reset").onclick=()=>setMode(true);
form.onsubmit=e=>{e.preventDefault();runPrediction(false,$("p-save-db").checked)};
form.oninput=e=>{
  updateBmi();
  if(e.target.id!=="p-save-db"&&baseline){
    resultReady=false;resetConversation();syncActions();
    $("saved-tip").textContent="表单已改变，重新评估后可导出或提问。";
  }
};
$("btn-preset-low").onclick=()=>choosePreset("low");
$("btn-preset-high").onclick=()=>choosePreset("high");
window.addEventListener("resize",resizePrediction);
window.addEventListener("themechange",()=>{
  if(current){const status=$("benefit").textContent;renderGauge(current);renderShap(current);renderRadar(current);if(!resultReady)$("benefit").textContent=status}
});
document.addEventListener("DOMContentLoaded",()=>{choosePreset("low");loadCohort();connectLiveUpdates(loadCohort)});

