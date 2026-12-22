const pCharts = {gauge:echarts.init($("chart-gauge")),shap:echarts.init($("chart-shap")),radar:echarts.init($("chart-user-radar"))};
const inputs = {age_years:"age",gender:"gender",height:"height",weight:"weight",ap_hi:"ap-hi",ap_lo:"ap-lo",cholesterol:"chol",gluc:"gluc",smoke:"smoke",alco:"alco",active:"active"};
const preset = {low:[34,1,165,56,112,72,1,1,0,0,1],high:[58,2,172,90,156,96,2,2,1,0,0]};
const form=$("predict-form");
let base,baseline,current,cohort,simulation=false,example=null,revision=0,timer,search=0,planning=false;
let resultReady=false,plans=[],simResult=null,pdfBusy=false,cohortVersion=0;
let predicting=false,saving=false;
const presetPatient=key=>Object.fromEntries(Object.keys(inputs).map((k,i)=>[k,preset[key][i]]));
function syncActions(){
  const valid=!!baseline&&resultReady&&!planning;
  $("predict-pdf").disabled=!valid||pdfBusy;
  for(const button of document.querySelectorAll(".prediction-png"))button.disabled=!valid;
  for(const key of Object.keys(preset)){
    $("btn-preset-"+key).disabled=saving;
    $("btn-preset-"+key).setAttribute("aria-pressed",String(example===key&&resultReady));
  }
  $("btn-predict").disabled=saving||predicting;
  $("btn-predict").textContent=saving?"正在保存…":predicting?"正在评估…":"开始风险预测";
  $("sim-mode").disabled=saving||predicting;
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
    const title=(example?"示例 · ":"")+(simulation?"干预模拟":"基础评估");
    const parameters=simResult?readSimulation():base;
    const label=title+" · "+parameters.weight+" kg · "+parameters.ap_hi+"/"+parameters.ap_lo+" mmHg · 胆固醇 "+parameters.cholesterol+" 级 · 血糖 "+parameters.gluc+" 级 · "+(parameters.smoke?"吸烟":"不吸烟")+"／"+(parameters.alco?"饮酒":"不饮酒")+"／"+(parameters.active?"规律运动":"不规律运动");
    const charts=[chartImage(label+" · 风险仪表盘",pCharts.gauge),
       chartImage(title+" · SHAP 贡献",pCharts.shap)];
    if(!simulation)charts.push(chartImage(title+" · 个体与群体画像",pCharts.radar));
    const seq=revision, planSet=plans;
    await exportPdf("predict",{...resultPayload(),charts},"CardioViz_风险评估.pdf",()=>seq===revision&&resultReady&&planSet===plans);
  }catch(e){showToast("导出失败，"+e.message,"error")}
  finally{pdfBusy=false;button.textContent="导出评估 PDF";syncActions()}
};
const signed=n=>(n>0?"+":"")+Number(n.toFixed(2));
const pct=n=>Number(n).toFixed(2)+"%";
function inputValues(){
  return Object.fromEntries(Object.entries(inputs).map(([k,id])=>{
    const raw=$("p-"+id).value.trim();
    return [k,raw===""?null:Number(raw)];
  }));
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
    if(current&&!simulation)renderRadar(current);
  }catch{
    if(id!==cohortVersion)return;
    cohort=null;
    $("chart-user-radar").previousElementSibling.querySelector(".chart-meta").textContent="暂未获得人群均值";
    if(current&&!simulation)renderRadar(current);
  }
}
async function runPrediction(key=null,save=false){
  if(saving||simulation||(!key&&predicting))return false;
  // Presets never read, overwrite, validate or save the user's draft.
  if(!key&&!form.reportValidity())return false;
  const p=key?presetPatient(key):inputValues();
  if(Object.values(p).some(v=>!Number.isFinite(v)))return false;
  if(p.ap_hi<=p.ap_lo){showToast("收缩压必须高于舒张压","error");return false}
  const seq=++revision;
  saving=!key&&save;
  predicting=true;
  resultReady=false;simResult=null;plans=[];
  resetConversation();syncActions();
  $("saved-tip").textContent=key?"正在加载"+(key==="low"?"低":"高")+"风险示例…":"正在评估个人输入…";
  try{
    const res=await predict(p,saving);
    if(res.saved_record_id){
      $("p-save-db").checked=false;
      showToast("已保存记录 #"+res.saved_record_id,"success");
    }
    if(seq!==revision)return false;
    base=p;baseline=res;example=key;
    resultReady=true;
    renderResult(res);
    return true;
  }catch(e){
    if(seq===revision){
      $("saved-tip").textContent="未能更新评估，请检查服务后重试。";
      showToast("预测失败，"+e.message,"error");
    }
    return false;
  }finally{
    if(seq===revision)predicting=false;
    if(save)saving=false;
    syncActions();
  }
}
function choosePreset(key){
  if(simulation)setMode(false);
  for(const [k,id] of Object.entries(inputs)){
    const field=$("p-"+id);
    if(field.type==="number")field.placeholder="例如 "+presetPatient(key)[k];
  }
  return runPrediction(key);
}
function renderGauge(res) {
  const detailSize=plotLabelSize(pCharts.gauge.getWidth())*2+2;
  const prob=res.risk_probability,orig=(simResult?.baseline||baseline).risk_probability;
  const color=prob<35?"#10a985":prob<65?"#d28c23":"#e8596e";
  const arc={type:"gauge",min:0,max:100,startAngle:180,endAngle:0,radius:"88%",center:["50%","71%"],
    axisTick:{show:false},splitLine:{show:false},axisLabel:{show:false},title:{show:false},detail:{show:false},
    axisLine:{lineStyle:{width:15,color:[[.35,"#20b894"],[.65,"#efbd52"],[1,"#ee6275"]]}},
    animationDurationUpdate:400};
  pCharts.gauge.setOption({
    series:[{...arc,axisLine:{show:false},pointer:{show:simulation,width:6,length:"95%",itemStyle:{color:"#91a2b7",opacity:.6}},data:[{value:orig}]},
      {...arc,pointer:{length:"87%",width:5,itemStyle:{color:ink()}},anchor:{show:true,size:11,itemStyle:{color:ink()}},
        detail:{show:true,offsetCenter:[0,"31%"],formatter:v=>pct(v),fontSize:detailSize,fontWeight:800,color,valueAnimation:true},data:[{value:prob}]}]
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
  const width=pCharts.shap.getWidth(), compact=width<460;
  const fontSize=plotLabelSize(width);
  const labelWidth=compact?fontSize*8+14:fontSize*10+24;
  const label=i=>(simulation&&isLocked(i)?"🔒 ":"")+i.label.replace(/（.*?）/,"").replace("体质指数 BMI","BMI")+(compact?"":"  "+i.value);
  const compare=items.map(i=>ref.has(i.feature)?i.baseline_shap??ref.get(i.feature):null);
  const series=[
    {type:"bar",barWidth:13,barGap:"-100%",z:2,data:items.map(i=>({
      value:i.shap_value,itemStyle:{color:i.shap_value>=0?"#f26878":"#18b38c",borderRadius:i.shap_value>=0?[0,4,4,0]:[4,0,0,4]},
      label:{position:i.shap_value>=0?"right":"left"}})),
      label:{show:true,color:ink(),fontWeight:700,fontSize,formatter:p=>(p.value>0?"+":"")+p.value.toFixed(3)},
      markLine:{symbol:"none",silent:true,label:{show:false},lineStyle:{type:"solid",color:ink(),opacity:.65},data:[{xAxis:0}]}},
    {type:"bar",z:4,silent:true,barWidth:13,data:simulation?compare:[],
      itemStyle:{color:"transparent",borderColor:"#8098ad",borderType:"dashed",borderWidth:1.3}}
  ];
  pCharts.shap.setOption({
    animationDurationUpdate:340,grid:{left:labelWidth,right:fontSize*4,top:8,bottom:fontSize+21},
    tooltip:{confine:true,trigger:"axis",formatter:p=>{
      const i=items[p[0].dataIndex];
      return i.label+" · "+i.value+"<br>SHAP　"+i.shap_value+(simulation?"<br>原始贡献　"+(ref.get(i.feature)??"未列入前列")+(ref.has(i.feature)&&i.shap_delta!=null?"<br>贡献变化　"+signed(i.shap_delta):""):"");
    }},
    xAxis:{type:"value",min:-max,max,interval:max/2,axisLabel:{color:ink(),fontSize,formatter:v=>+v.toFixed(2)},splitLine:{lineStyle:{color:gridColor()}}},
    yAxis:{type:"category",inverse:true,data:items.map(label),axisLine:{show:false},axisTick:{show:false},
      axisLabel:{align:"left",margin:labelWidth-5,interval:0,color:ink(),fontSize}},
    series
  });
}
function renderRadar(res) {
  const fontSize=plotLabelSize(pCharts.radar.getWidth());
  const indicators=cohort?.indicators||["年龄","BMI","收缩压","舒张压","胆固醇","血糖"].map((name,i)=>({name,max:[75,40,180,110,3,3][i]}));
  const data=[[example?"示例个体":"当前个体",res.radar_profile,"#13ab96"]];
  if(cohort?.healthy[0]>0)data.push(["未患病均值",cohort.healthy,"#349eda"]);
  if(cohort?.disease[0]>0)data.push(["患病均值",cohort.disease,"#ef7286"]);
  pCharts.radar.setOption({
    tooltip:{},legend:{top:4,itemWidth:15,textStyle:{color:ink(),fontSize}},
    radar:{radius:"60%",center:["50%","56%"],indicator:indicators.map((a,i)=>({...a,max:Math.max(a.max,res.radar_profile[i])})),
      axisName:{color:ink(),fontSize},splitArea:{areaStyle:{color:[gridColor(),"transparent"]}},splitLine:{lineStyle:{color:gridColor()}}},
    series:[{type:"radar",data:data.map(([name,value,color],i)=>({name,value,lineStyle:{color,width:2,type:i?"dashed":"solid"},itemStyle:{color},areaStyle:{color,opacity:i?0:.18}}))}]
  },true);
}
function renderResult(res) {
  current=res;
  const dm=res.derived_metrics;
  $("res-level").textContent=res.risk_level;$("res-bp").textContent=dm.bp_level;
  $("res-bmi").textContent=dm.bmi+" · "+dm.bmi_status;$("res-pp").textContent=dm.pulse_pressure+" mmHg";
  const source=example?(example==="low"?"低风险示例":"高风险示例"):"个人评估";
  $("saved-tip").textContent=source+" · "+(simulation?"实时试算，未入库":res.saved_record_id?"已保存记录 #"+res.saved_record_id:"未入库");
  renderGauge(res);renderShap(res);
  if(!simulation)renderRadar(res);
}
function setMode(on){
  stopPlan();clearTimeout(timer);simRequest?.abort();revision++;
  simResult=null;plans=[];resetConversation();
  simulation=on;
  $("prediction-grid").classList.toggle("simulating",on);
  $("sim-mode").setAttribute("aria-pressed",String(on));$("base-mode").setAttribute("aria-pressed",String(!on));
  document.querySelector(".predict-form-card").hidden=on;
  $("profile-card").hidden=on;
  for(const id of ["benefit","sim-controls","sim-reset","baseline-key","sim-tools","advisor-toggle"])$(id).hidden=!on;
  expandAdvisor(!on);
  $("result-heading").textContent=on?"实时风险对比":"风险预测结果";
  if(on)initSimulation();
  resizePrediction();
  resultReady=!!baseline;
  if(baseline)renderResult(baseline);
  syncActions();
}
function resizePrediction(){
  for(const chart of Object.values(pCharts))if(chart.getDom().clientWidth)chart.resize();
  if(current)renderShap(current);
}
$("sim-mode").onclick=async()=>{
  if(simulation||predicting||saving)return;
  // Editing a draft invalidates the preview. Explicitly selecting a preset reactivates it.
  if(!resultReady&&!(await runPrediction()))return;
  if(resultReady&&base&&!simulation)setMode(true);
};
$("base-mode").onclick=()=>{if(simulation)setMode(false)};
$("sim-reset").onclick=()=>setMode(true);
form.onsubmit=e=>{e.preventDefault();runPrediction(null,$("p-save-db").checked)};
form.oninput=e=>{
  if(e.target.id==="p-save-db")return;
  updateBmi();
  revision++;predicting=false;resultReady=false;example=null;
  resetConversation();syncActions();
  $("saved-tip").textContent=baseline?"表单已改变，图表为上次结果。请重新评估。":"请填完表单后开始评估，或选择示例预览。";
};
$("btn-preset-low").onclick=()=>choosePreset("low");
$("btn-preset-high").onclick=()=>choosePreset("high");
for(const [name,chart] of Object.entries(pCharts)){
  const render={gauge:renderGauge,shap:renderShap,radar:renderRadar}[name];
  let fontSize;
  new ResizeObserver(()=>{
    if(!chart.getDom().clientWidth)return;
    chart.resize();
    const nextSize=plotLabelSize(chart.getWidth());
    if(current&&name==="gauge"&&fontSize!==nextSize){
      chart.setOption({series:[{}, {detail:{fontSize:nextSize*2+2}}]});
    }
    if(current&&(name==="shap"||(name==="radar"&&fontSize!==nextSize)))render(current);
    fontSize=nextSize;
  }).observe(chart.getDom());
}
window.addEventListener("themechange",()=>{
  if(current){const status=$("benefit").textContent;renderGauge(current);renderShap(current);if(!simulation)renderRadar(current);if(!resultReady)$("benefit").textContent=status}
});
document.addEventListener("DOMContentLoaded",()=>{updateBmi();choosePreset("low");loadCohort();connectLiveUpdates(loadCohort)});
