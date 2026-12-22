const charts = {
  distribution: null,
  bubble: null,
  radar: null,
  heatmap: null,
  terrain:null, motion:null, sankey:null, explorer:null
};
let explorerRows=[],source=[],extra=[],streamTimer,activeParams=new URLSearchParams();
let ready=false,requestId=0,driftChart;
const chartRenderers = {bubble:renderBubble, radar:renderRadar, heatmap:renderHeatmap, sankey:renderSankey, explorer:renderExplorer};
let renderedChartData;
const pointDisplays={
  bubble:{mode:"sample",size:Cohort.displayLimit},
  explorer:{mode:"sample",size:Cohort.displayLimit}
};
const pointKeys={bubble:"bubble",explorer:"scatter_3d"};
const pointRendering=new Set();
const largePointThreshold=4000;
function pointPerformance(n){
  return n>largePointThreshold?{progressive:2500,progressiveThreshold:largePointThreshold,progressiveChunkMode:"mod"}:{progressive:0};
}
function pointBusy(name,busy){
  if(busy)pointRendering.add(name);else pointRendering.delete(name);
  syncTools();
}
const SANKEY_NODE_COLORS = {
  女性: "#ec4899",
  男性: "#2563eb",
  不吸烟: "#0d9488",
  吸烟: "#ea580c",
  胆固醇正常: "#059669",
  胆固醇偏高: "#d97706",
  胆固醇很高: "#b91c1c",
  规律运动: "#259fd4",
  缺乏运动: "#7c3aed",
  未患病: "#10b981",
  患心血管疾病: "#ed657e",
};

function initCharts() {
  const darkTheme = {
    backgroundColor: "transparent",
    textStyle: { color: ink() },
    tooltip: { backgroundColor: panelColor(), borderColor: "#334155", textStyle: { color: ink() } },
  };
  charts.distribution = new Distribution();
  charts.bubble = echarts.init(document.getElementById("chart-bubble"), darkTheme);
  charts.radar = echarts.init(document.getElementById("chart-radar"), darkTheme);
  charts.heatmap = echarts.init(document.getElementById("chart-heatmap"), darkTheme);
  charts.sankey = echarts.init(document.getElementById("chart-sankey"), darkTheme);
  charts.explorer = echarts.init(document.getElementById("chart-explorer"), darkTheme);
  for(const key of ["bubble","explorer"])charts[key].on("finished",()=>pointBusy(key,false));

  charts.heatmap.on("click", (params) => {
    const cell = params && (params.value || (params.data && params.data.value) || params.data);
    if (!Array.isArray(cell) || !cell[3]) return;

    const xLabels = charts.heatmap.getOption().xAxis[0].data;
    const yLabels = charts.heatmap.getOption().yAxis[0].data;
    const ageGroup = xLabels[Number(cell[0])];
    const bpLevel = yLabels[Number(cell[1])];
    if (!ageGroup || !bpLevel) return;

    document.getElementById("f-age-group").value = ageGroup;
    document.getElementById("f-bp-level").value = bpLevel;
    showToast(`已筛选 ${ageGroup} × ${bpLevel}`);
    loadDashboard();
  });

  const linkDiseaseFilter = (params) => {
    const row = params && params.value;
    if (!Array.isArray(row)) return;
    const cardio = Number(row[3]);
    if (![0, 1].includes(cardio)) return;
    document.getElementById("f-cardio").value = String(cardio);
    showToast(`已按散点患病状态筛选：${cardio ? "患病" : "未患病"}人群`, "info");
    loadDashboard();
  };
  charts.terrain=new RiskBinChart(region=>{
    if(loading)return;
    riskSelection=region;
    $("f-chol").value=String(region.level);
    showToast("已圈选脉压差与 BMI 区间");
    loadDashboard();
  });
  charts.motion=new Motion();
  charts.bubble.on("click", linkDiseaseFilter);
  charts.explorer.on("click", (params) => {
    const row = params && params.value;
    if (!Array.isArray(row)) return;
    document.getElementById("f-cardio").value = String(Number(row[2]));
    showToast(`自定义探索已联动：${Number(row[2]) ? "患病" : "未患病"}人群`, "info");
    loadDashboard();
  });

  for(const [name,chart] of Object.entries(charts)){
    const el=chart.el||chart.getDom();
    let w=el.clientWidth,h=el.clientHeight;
    let fontSize=dashboardLabelSize(el);
    let fullscreen=!!el.closest(".chart-fullscreen-panel");
    const refreshLayout = () => {
      const nextFullscreen=!!el.closest(".chart-fullscreen-panel");
      const nextSize=dashboardLabelSize(el);
      if(w===el.clientWidth&&h===el.clientHeight&&fullscreen===nextFullscreen&&fontSize===nextSize)return;
      w=el.clientWidth;h=el.clientHeight;
      if(!w||!h)return;
      chart.resize();
      if(renderedChartData&&chartRenderers[name]&&!el.classList.contains("empty")&&(name==="heatmap"||fontSize!==nextSize)){
        const option=chart.getOption();
        chartRenderers[name](renderedChartData[name]);
        const viewState={};
        if(option?.dataZoom?.length) viewState.dataZoom=option.dataZoom.map(({start,end})=>({start,end}));
        if(option?.legend?.length) viewState.legend=option.legend.map(({selected})=>({selected}));
        if(Object.keys(viewState).length) chart.setOption(viewState);
      }
      fontSize=nextSize;
      fullscreen=nextFullscreen;
    };
    new ResizeObserver(refreshLayout).observe(el);
    el.closest("[data-chart]").addEventListener("chartfullscreenchange",refreshLayout);
  }
}

function getFilterQuery() {
  const params = new URLSearchParams();
  const map = {
    gender: "f-gender",
    age_group: "f-age-group",
    bp_level: "f-bp-level",
    systolic_bin: "f-systolic-bin",
    cholesterol: "f-chol",
    smoke: "f-smoke",
    cardio: "f-cardio",
  };
  Object.entries(map).forEach(([key, id]) => {
    const val = document.getElementById(id).value;
    if (val !== "") params.set(key, val);
  });
  if(riskSelection) {
    const {pp,bmi}=riskSelection;
    if(pp.min!==null)params.set("min_pulse_pressure",pp.min);
    if(pp.max!==null)params.set("max_pulse_pressure",pp.max);
    params.set("min_bmi",bmi.min);
    params.set("max_bmi",bmi.max);
  }
  for(const [name,display] of Object.entries(pointDisplays)){
    params.set(name+"_mode",display.mode);
    params.set(name+"_sample_size",String(display.size));
  }
  return params.toString();
}

let aggregates=null,loading=false,pdfBusy=false,rowsValid=false,refreshTimer,riskSelection=null;
function dashboardStatus(text=""){
  $("data-notice").textContent=text;
  $("data-notice").hidden=!text;
}
function sampleStatus(data,key){
  const total=data.overview.total_count,points=data[key].length;
  const meta=data.point_sampling?.[key]??data.sampling;
  const mode=meta?.mode??pointDisplays[key==="bubble"?"bubble":"explorer"].mode;
  const method=total===0?"无匹配记录":points===total?(mode==="full"?"全量绘制":"抽样数覆盖全部 · 全部绘制"):
    meta?.method==="stratified_without_replacement"?"分层随机不放回 · 固定种子":
    meta?.method==="random_without_replacement"?"随机不放回 · 固定种子":"抽样展示";
  const scope="绘图点数为图表读入的真实记录数；重叠、缩放或隐藏图例只影响可见点，不改变统计口径。";
  return {
    counts:`全量统计 ${total.toLocaleString()} 条 · 绘图 ${points.toLocaleString()} 点`,
    method,
    tip:total===0?"当前筛选无匹配记录。":points===total?"当前筛选范围的全部记录均参与统计和绘图。"+scope:
      `先筛选全部记录并统计，再抽取 ${points.toLocaleString()} 条用于绘图。`+
      (meta?.method==="stratified_without_replacement"?` 以患病状态 × 胆固醇等级组合分层，样本数足够时每个非空层至少一条，剩余按比例分配；层内不放回随机抽样，固定种子 ${meta.seed}。`:
        meta?.method==="random_without_replacement"?` 随机不放回抽样，固定种子 ${meta.seed}。`:"")+scope
  };
}
function setSampleStatuses(data,message="等待数据加载",names=Object.keys(pointKeys)){
  for(const name of names){
    const id=name==="bubble"?"bubble-count":"explore-count",key=pointKeys[name];
    const el=$(id),counts=el.querySelector(".sample-counts"),method=el.querySelector(".sample-method");
    const status=data?sampleStatus(data,key):{counts:message,method:"",tip:message};
    counts.textContent=status.counts;
    method.textContent=status.method;
    method.hidden=!status.method;
    el.title=status.tip;
  }
}
function stopStream(){
  clearInterval(streamTimer);streamTimer=null;extra=[];
  $("stream").textContent="▷ 数据流演示";$("stream-info").hidden=true;
}
function syncTools(){
  const busy=pointRendering.size>0;
  $("btn-refresh").disabled=loading;
  $("btn-export-report").disabled=!ready||loading||busy||pdfBusy||!!extra.length||!rowsValid||!aggregates?.overview.total_count;
  $("btn-export-report").title=extra.length?"停止演示后可导出实测数据":busy?"等待点图完整绘制":"导出筛选结果与当前图表";
  for(const key of ["bubble","explorer"]){
    const button=$(key+"-export");
    button.disabled=!ready||loading||pointRendering.has(key)||!renderedChartData?.overview.total_count;
    button.title=pointRendering.has(key)?"正在分批绘制，请稍候":"导出当前点图 PNG";
    $(key+"-sample-size").disabled=$(key+"-point-mode").value==="full";
    $(key+"-point-note").hidden=loading||!pointRendering.has(key);
  }
  $("stream").disabled=(!ready||!rowsValid||loading)&&!extra.length;
}
function mergePointSet(data,key,point){
  const metadata={...data.point_sampling,[key]:point.sampling};
  return {...data,[key]:point.values,point_sampling:metadata,sampling:metadata.scatter_3d??data.sampling};
}
function applyPointDisplay(name){
  const mode=$(name+"-point-mode").value;
  const input=$(name+"-sample-size"),previous=pointDisplays[name];
  const size=mode==="sample"?Number(input.value):previous.size;
  if(!Number.isSafeInteger(size)||size<1||size>2147483647){
    input.disabled=false;input.reportValidity();return;
  }
  const changed=mode!==previous.mode||size!==previous.size;
  pointDisplays[name]={mode,size};
  input.value=String(size);
  syncTools();
  if(!changed)return;
  activeParams.set(name+"_mode",mode);
  activeParams.set(name+"_sample_size",String(size));
  // Display-only changes reuse synchronized details and update only this
  // card's dataset, ECharts instance, metadata and export state.
  if(ready&&rowsValid&&!loading&&renderedChartData){
    const rows=Cohort.filter(extra.length?source.concat(extra):source,activeParams);
    const key=pointKeys[name],point=Cohort.pointSet(rows,pointDisplays[name],key);
    if(aggregates&&!extra.length)aggregates=mergePointSet(aggregates,key,point);
    renderedChartData=mergePointSet(renderedChartData,key,point);
    setSampleStatuses(renderedChartData,undefined,[name]);
    renderPointChart(renderedChartData,name);
    syncTools();
  }else refresh(false);
}
function renderPointChart(data,name){
  const key=pointKeys[name],chart=charts[name];
  if(name==="explorer")explorerRows=data[key];
  chart.getDom().classList.toggle("empty",!data[key].length);
  if(!data[key].length){chart.clear();pointBusy(name,false);}
  else if(name==="bubble")renderBubble(data.bubble);
  else renderExplorer();
}
function renderPointCharts(data){
  for(const name of Object.keys(pointKeys))renderPointChart(data,name);
}
function loadDashboard(){
  const params=new URLSearchParams(getFilterQuery());
  const level=params.get("cholesterol");
  if(level&&level!==activeParams.get("cholesterol"))charts.terrain.setLevel(Number(level));
  activeParams=params;
  renderFilterSummary();
  refresh(false);
}
async function refresh(force=true) {
  const id=++requestId, query=activeParams.toString();
  loading=true;syncTools();
  dashboardStatus("正在同步当前筛选范围的统计与图表…");
  setSampleStatuses(null,"正在同步 · 暂保留上次图表");
  try{
    const riskContext = new URLSearchParams();
    for (const key of ["gender","age_group","bp_level","systolic_bin","smoke","cardio"]) {
      if(activeParams.has(key))riskContext.set(key,activeParams.get(key));
    }
    const [agg,detail,risk]=await Promise.allSettled([
      apiFetch("/api/analytics/dashboard?"+query),Cohort.load(force),
      apiFetch("/api/analytics/risk-bins?"+riskContext)
    ]);
    if(id!==requestId)return;
    if(detail.status==="rejected"&&agg.status==="rejected")throw agg.reason;
    let rows=detail.value;
    let data=agg.value;
    if(!data&&!force)return refresh(true);
    if(data&&rows&&data.overview.total_count!==Cohort.filter(rows,activeParams).length){
      if(!force)return refresh(true);
      rows=null;
    }
    // Also supports older servers whose dashboard route does not know point_mode.
    // The same complete synchronized detail scope can generate exact point arrays locally.
    if(data&&rows){
      const mismatch=Object.entries(pointKeys).some(([name,key])=>{
        const display=pointDisplays[name],meta=data.point_sampling?.[key];
        const expected=display.mode==="full"?data.overview.total_count:Math.min(data.overview.total_count,display.size);
        return meta?.mode!==display.mode||meta?.display_count!==expected||data[key].length!==expected||
          (display.mode==="sample"&&meta?.limit!==display.size)||
          (expected<data.overview.total_count&&meta?.method!=="stratified_without_replacement");
      });
      if(mismatch)data={...data,...Cohort.pointData(Cohort.filter(rows,activeParams),pointDisplays)};
    }
    source=rows||[];rowsValid=!!rows;
    const stoppedDemo=!rowsValid&&(extra.length||streamTimer);
    if(stoppedDemo)stopStream();
    aggregates=data||null;
    ready=true;
    charts.terrain.update(risk.value);
    renderAll(true);
    if(!rowsValid)dashboardStatus("明细未能与汇总同步，分布对比和报告已停用。"+(stoppedDemo?"数据流演示已停止。":"")+"请刷新数据。");
    else if(!data)dashboardStatus("汇总接口暂不可用，已用记录明细计算图表。请刷新后再导出。");
    else if(!data.gapminder)dashboardStatus("当前为旧版后台，动态气泡按单岁分组。使用 V2 后端可启用平滑轨迹和 PDF。");
    else dashboardStatus();
  }catch(err){
    if(id!==requestId)return;
    ready=false;rowsValid=false;source=[];aggregates=null;
    if(extra.length||streamTimer)stopStream();
    setSampleStatuses(null,"同步失败 · 暂保留上次图表");
    dashboardStatus("本次同步失败，页面可能保留上次图表。请检查服务后刷新。"+err.message);
  }finally{if(id===requestId){loading=false;syncTools()}}
}
function scheduleRefresh(){
  clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>refresh(true),350);
}
function renderAll(fromRefresh=false){
  if(!ready||(loading&&!fromRefresh))return;
  syncTools();
  const all=extra.length?source.concat(extra):source;
  const rows=Cohort.filter(all,activeParams);
  const data=extra.length||!aggregates?Cohort.analytics(rows,pointDisplays):aggregates;
  renderKPIs(data.overview);
  charts.motion.update(rows,data.gapminder,!!extra.length);
  explorerRows=data.scatter_3d;
  setSampleStatuses(data);
  charts.distribution.update(rows);
  renderedChartData=data;
  renderPointCharts(data);
  for(const [name,render] of Object.entries(chartRenderers)){
    if(name==="bubble"||name==="explorer")continue;
    const c=charts[name];
    c.getDom().classList.toggle("empty",name!=="heatmap"&&!data.overview.total_count);
    if(!data.overview.total_count&&name!=="heatmap")c.clear();
    else {
      render(data[name]);
      if(name!=="heatmap")c.setOption({tooltip:{confine:true,backgroundColor:panelColor(),textStyle:{color:ink()}}});
    }
  }
  if(extra.length)$("stream-info").textContent=`数据流演示 · 已加入 ${extra.length.toLocaleString()} 条高龄患病模拟样本，当前筛选命中 ${rows.filter(r=>r.id<0).length} 条。风险分沿用抽样源，停止即还原。`;
}
function renderKPIs(ov){
  const n=ov.total_count;
  $("kpi-total").textContent=n.toLocaleString();
  $("kpi-version").textContent=extra.length?"包含模拟样本 · 仅本页":rowsValid?"全库 "+source.length.toLocaleString()+" 条记录":"后台筛选汇总";
  $("kpi-disease-rate").textContent=n?ov.disease_rate+"%":"—";
  $("kpi-disease-count").textContent="患病样本 "+ov.disease_count.toLocaleString()+" 人";
  $("kpi-ap-hi").textContent=n?ov.avg_ap_hi+" mmHg":"—";
  $("kpi-age-bmi").textContent=n?`平均年龄 ${ov.avg_age} 岁 · BMI ${ov.avg_bmi}`:"无匹配记录";
  $("kpi-high-risk-rate").textContent=n?ov.high_risk_rate+"%":"—";
  $("kpi-high-risk-count").textContent="高风险样本 "+ov.high_risk_count.toLocaleString()+" 人";
  if(extra.length)$("kpi-total").animate([{opacity:.5,transform:"translateY(4px)"},{opacity:1,transform:"none"}],380);
}
function toggleStream(){
  if(extra.length||streamTimer){
    stopStream();renderAll();return;
  }
  if(!ready)return showToast("请等数据加载完成");
  function batch(){
    if(loading||!ready||!rowsValid||pointRendering.size)return;
    try{
      const newRows=Cohort.generate(source,500,true,true);
      for(const r of newRows)r.id-=extra.length;
      extra.push(...newRows);renderAll();
      if(extra.length>=10000){clearInterval(streamTimer);streamTimer=null;$("stream").textContent="还原演示数据"}
    }catch(err){clearInterval(streamTimer);streamTimer=null;$("stream-info").hidden=true;$("stream").textContent="▷ 数据流演示";showToast(err.message,"error")}
  }
  $("stream").textContent="Ⅱ 停止并还原";$("stream-info").hidden=false;
  streamTimer=setInterval(batch,1500);batch();
}
function checkImport(){
  try{
    const raw=localStorage.getItem("cv-import-v3.1");
    if(!raw)return;
    const record=JSON.parse(raw);
    $("compare").hidden=false;
    if(sessionStorage.getItem("cv-seen-v3.1")!==String(record.time)){
      showToast("已导入 "+Number(record.count)+" 条，点击右上角“对比导入前后”查看变化","success",6500);
      sessionStorage.setItem("cv-seen-v3.1",record.time);
    }
    if(!$("drift").hidden)showDrift();
  }catch{}
}
function showDrift(){
  const {before,after,count,time}=JSON.parse(localStorage.getItem("cv-import-v3.1"));
  $("drift").hidden=false;
  $("drift-title").textContent=new Date(time).toLocaleString()+" · 导入 "+Number(count)+" 条 · 全库快照，不受当前筛选或数据流影响";
  $("drift-stats").replaceChildren();
  for(const [key,title,unit] of [["total_count","记录数","条"],["disease_rate","患病率","百分点"],["avg_ap_hi","平均收缩压","mmHg"],["avg_bmi","平均 BMI",""],["avg_risk","平均风险分","百分点"]]){
    const el=document.createElement("div");
    const a=before[key],b=after[key],d=Cohort.round(b-a,2);
    el.textContent=title+"　"+(a??"—")+" → "+(b??"—")+(unit==="百分点"?"%":"");
    const strong=document.createElement("strong");
    strong.textContent=a==null||b==null?"—":(d>0?"+":"")+d+" "+unit;el.append(strong);$("drift-stats").append(el);
  }
  driftChart??=echarts.init($("drift-chart"));
  driftChart.resize();
  driftChart.setOption({tooltip:{trigger:"axis",valueFormatter:v=>v+"%"},legend:{textStyle:{color:ink()}},
    grid:{left:48,top:55,bottom:40,right:20},xAxis:{type:"category",data:Cohort.ages,axisLabel:{color:ink(),fontSize:10}},
    yAxis:{type:"value",name:"年龄占比",nameTextStyle:{color:ink()},axisLabel:{formatter:"{value}%",color:ink()},splitLine:{lineStyle:{color:gridColor()}}},
    series:[{type:"bar",name:"导入后",data:after.dist,barWidth:"52%",itemStyle:{color:"#219daeb0",borderRadius:[5,5,0,0]}},
      {type:"bar",name:"导入前",data:before.dist,barWidth:"52%",barGap:"-100%",itemStyle:{color:"transparent",borderColor:isDark()?"#ffc580":"#b05e20",borderWidth:2,borderType:"dashed",borderRadius:[5,5,0,0]}}]},true);
}

function renderFilterSummary() {
  const labels = {
    "f-gender": { "1": "女性", "2": "男性" },
    "f-age-group": {},
    "f-bp-level": {},
    "f-systolic-bin": {},
    "f-chol": { "1": "胆固醇正常", "2": "胆固醇偏高", "3": "胆固醇远高于正常" },
    "f-smoke": { "0": "不吸烟", "1": "吸烟" },
    "f-cardio": { "0": "未患病", "1": "患心血管疾病" },
  };
  const ids = ["f-gender", "f-age-group", "f-bp-level", "f-systolic-bin", "f-chol", "f-smoke", "f-cardio"];
  const names = {
    "f-gender": "性别", "f-age-group": "年龄段", "f-bp-level": "综合血压", "f-systolic-bin": "收缩压",
    "f-chol": "胆固醇", "f-smoke": "吸烟史", "f-cardio": "患病状态",
  };
  const active = ids.map((id) => {
    const el = document.getElementById(id);
    if (!el.value) return null;
    const valueLabel = labels[id][el.value] || el.options[el.selectedIndex]?.text || el.value;
    return `${names[id]}：${valueLabel}`;
  }).filter(Boolean);
  if(riskSelection){
    const {pp,bmi}=riskSelection;
    active.push(`脉压差：${pp.label} mmHg`,`BMI：${bmi.label}`);
  }
  $("clear-density-region").hidden=!riskSelection;
  const container = document.getElementById("filter-summary");
  container.hidden=!active.length;
  container.replaceChildren();
  const label = document.createElement("span");
  label.className = "filter-summary-label";
  label.textContent = "当前范围";
  container.appendChild(label);
  if (!active.length) {
    const chip = document.createElement("span");
    chip.className = "filter-chip is-default";
    chip.textContent = "全部样本";
    container.appendChild(chip);
    return;
  }
  active.forEach((item) => {
    const chip = document.createElement("span");
    chip.className = "filter-chip";
    chip.textContent = item;
    container.appendChild(chip);
  });
}

// The light theme needs visible rails on a bright canvas; the palette of data stays unchanged.
function lightZoomStyle() {
  if (isDark()) return {};
  return {
    borderColor:"#829eb5", backgroundColor:"#eaf4fb", fillerColor:"rgba(37,135,185,.24)",
    dataBackground:{lineStyle:{color:"#819fb6"},areaStyle:{color:"#c4dbe9"}},
    selectedDataBackground:{lineStyle:{color:"#3685b1"},areaStyle:{color:"#a2cce3"}},
    handleStyle:{color:"#ffffff",borderColor:"#397da6",borderWidth:1.5},
    moveHandleStyle:{color:"#518eb4"}
  };
}
function dashboardGridColor(darkColor) {
  return isDark() ? darkColor : gridColor();
}
function renderBubble(rows) {
  const fontSize=dashboardLabelSize(charts.bubble.getDom());
  const large=rows.length>largePointThreshold;
  pointBusy("bubble",large);
  const healthy = rows.filter((r) => r[3] === 0);
  const disease = rows.filter((r) => r[3] === 1);
  const cholText = { 1: "正常", 2: "偏高", 3: "远高于正常" };
  const shapeMap = { 1: "circle", 2: "triangle", 3: "diamond" };

  const formatData = (list) =>
    list.map((d) => ({
      value: d,
      symbol: shapeMap[d[4]] || "circle",
    }));

  charts.bubble.setOption({
    animation:!large,
    tooltip: {
      confine:true,backgroundColor:panelColor(),textStyle:{color:ink(),fontSize:Math.max(14,fontSize-2)},
      formatter: (p) => {
        const d = p.value;
        return `
          <b>${p.seriesName}</b>（ID: ${d[6]}）<br/>
          血压：${d[0]} / ${d[1]} mmHg<br/>
          BMI：${d[2]}<br/>
          年龄：${d[5]} 岁<br/>
          胆固醇：${cholText[d[4]] || d[4]}
        `;
      },
    },
    legend: {
      top: 4,
      data: ["未患病", "患心血管疾病"],
      textStyle: { fontWeight: 600, color: ink(), fontSize },
    },
    grid: { left: 32 + fontSize*2, right: 24, top: 46, bottom: 64 + fontSize },
    dataZoom: [
      { type: "inside" },
      { type: "slider", height: 18, bottom: 8,showDataShadow:!large, textStyle:{color:ink(),fontSize:Math.max(12,fontSize-3)}, ...lightZoomStyle() },
    ],
    xAxis: {
      axisLabel:{color:ink(),fontSize},nameTextStyle:{color:ink(),fontSize},name: "收缩压(mmHg)",
      nameLocation: "middle",
      nameGap: fontSize+13,
      min: 70,
      max: 240,
      splitLine: { lineStyle: { color: dashboardGridColor("rgba(148,163,184,.16)") } },
    },
    yAxis: {
      axisLabel:{color:ink(),fontSize},nameTextStyle:{color:ink(),fontSize},name: "舒张压(mmHg)",nameLocation:"middle",nameGap:fontSize*2+8,
      min: 40,
      max: 150,
      splitLine: { lineStyle: { color: dashboardGridColor("rgba(148,163,184,.16)") } },
    },
    series: [
      {
        name: "未患病",
        type: "scatter",
        data: formatData(healthy),
        ...pointPerformance(rows.length),
        symbolSize: (val) => Math.max(6, Math.min(24, (val[2] - 14) * 0.85)),
        itemStyle: { color: "rgba(2, 132, 199, 0.65)", borderColor: "#0369a1", borderWidth: 1 },
      },
      {
        name: "患心血管疾病",
        type: "scatter",
        data: formatData(disease),
        ...pointPerformance(rows.length),
        symbolSize: (val) => Math.max(6, Math.min(24, (val[2] - 14) * 0.85)),
        itemStyle: { color: "rgba(220, 38, 38, 0.65)", borderColor: "#991b1b", borderWidth: 1 },
      },
    ],
  }, true);
}

function renderRadar(radar) {
  const fontSize=dashboardLabelSize(charts.radar.getDom());
  charts.radar.setOption({
    tooltip: { trigger: "item", textStyle:{fontSize:Math.max(14,fontSize-2)} },
    legend: {
      top: 4,
      data: ["健康群体均值", "患病群体均值"].filter((_,i)=>[radar.healthy,radar.disease][i][0]>0),
      textStyle: { fontWeight: 600, color: ink(), fontSize },
    },
    radar: {
      radius: "61%",
      center: ["50%", "55%"],
      indicator: radar.indicators.map((a,i)=>({...a,max:Math.max(a.max,radar.healthy[i]||0,radar.disease[i]||0)})),
      axisName: { color: ink(), fontWeight: 700, fontSize },
      splitArea: { areaStyle: { color: isDark()?["#1b2a40", "#142135"]:["#eff7fc","#fff"] } },
      ...(isDark()?{}:{axisLine:{lineStyle:{color:"#89a6bc"}},splitLine:{lineStyle:{color:"#a4bbce"}}}),
    },
    series: [
      {
        type: "radar",
        data: [
          {
            name: "健康群体均值",
            value: radar.healthy,
            lineStyle: { color: "#259fd4", width: 2.5 },
            itemStyle: { color: "#259fd4" },
            areaStyle: { color: "rgba(2, 132, 199, 0.22)" },
          },
          {
            name: "患病群体均值",
            value: radar.disease,
            lineStyle: { color: "#ed657e", width: 2.5 },
            itemStyle: { color: "#ed657e" },
            areaStyle: { color: "rgba(220, 38, 38, 0.22)" },
          },
        ].filter(d=>d.value[0]>0),
      },
    ],
  }, true);
}

function renderHeatmap(hm) {
  const scaleMin=0,scaleMax=100;
  const fontSize=dashboardLabelSize(charts.heatmap.getDom(),11);
  const values=new Map(hm.data.filter(d=>d[3]>0&&Number.isFinite(d[2])).map(d=>[d[0]+":"+d[1],d]));
  const coloredData=hm.y_labels.flatMap((_,y)=>hm.x_labels.map((_,x)=>{
    const d=values.get(x+":"+y);
    if(!d)return {value:[x,y,0,0,null],itemStyle:{color:isDark()?"#203249":"#edf2f7"},
      label:{color:ink()},emphasis:{disabled:true},cursor:"default"};
    const rgb=RiskScale.rgb(d[2]);
    return {value:d,itemStyle:{color:"rgb("+rgb.join(",")+")"},label:{color:RiskScale.text(rgb)}};
  }));
  document.querySelector(".heatmap-static-gradient").style.background="linear-gradient(90deg,"+RiskScale.stops.join(",")+")";

  charts.heatmap.setOption({
    animationDuration: 250,animationDurationUpdate:350,
    tooltip: {
      confine: true,
      backgroundColor: isDark()?"#0b1b2d":"#fbfeff",
      borderColor: isDark()?"#3c6685":"#82a9c3",
      textStyle: { color: isDark()?"#f2f8ff":"#17354e", fontSize:Math.max(14,fontSize-2) },
      formatter: (p) => {
        const d = p.value;
        if(!d[3])return "该组暂无样本";
        return `
          <div style="font-weight:800;margin-bottom:6px;">${hm.x_labels[d[0]]} × ${hm.y_labels[d[1]]}</div>
          <div>患病率：<b style="color:${isDark()?"#ffbd66":"#9a5005"};font-size:${Math.max(16,fontSize)}px;">${d[2]}%</b></div>
          <div>样本人数：${Number(d[3]).toLocaleString()} 人</div>
          <div>平均 BMI：${d[4]}</div>
        `;
      },
    },
    grid: { left: Math.ceil(fontSize*5.5), right: 4, top: 10, bottom: fontSize+24 },
    xAxis: {
      type: "category",
      data: hm.x_labels,
      splitArea: { show: false },
      axisLine: { lineStyle: { color: "#45617d" } },
      axisTick: { show: false },
      axisLabel: { color: ink(), fontWeight: 700, fontSize, margin: 6,interval:0,formatter:s=>s.replace("岁及以上","+").replace("岁","") },
    },
    yAxis: {
      type: "category",
      data: hm.y_labels,
      splitArea: { show: false },
      axisLine: { lineStyle: { color: "#45617d" } },
      axisTick: { show: false },
      axisLabel: { color: ink(), fontWeight: 700, fontSize, margin: 6,interval:0,formatter:s=>s.replace("岁及以上","+").replace("岁","") },
    },
    // No visualMap: no draggable slider or floating color controller.
    series: [{
      name: "患病率",
      type: "heatmap",
      data: coloredData,
      progressive: 0,
      itemStyle: { borderColor:panelColor(), borderWidth:4, borderRadius:6 },
      label: {
        show: true,
        formatter: p=>p.value[3]?p.value[2].toFixed(1)+"%":"—",
        color: "#ffffff",
        fontWeight: 800,
        fontSize,
        textBorderColor: "rgba(4,13,24,.78)",
        textBorderWidth: 0,
      },
      emphasis: {
        itemStyle: {
          borderColor: "#ffffff",
          borderWidth: 2,
          shadowBlur: 14,
          shadowColor: "rgba(56,189,248,.55)",
        },
        label: { fontSize, fontWeight: 900 },
      },
    }],
  });

  const minEl = document.getElementById("heatmap-legend-min");
  const maxEl = document.getElementById("heatmap-legend-max");
  if (minEl) minEl.textContent = `${scaleMin}%`;
  if (maxEl) maxEl.textContent = `${scaleMax}%`;
}

function renderSankey(sk) {
  const fontSize=dashboardLabelSize(charts.sankey.getDom());
  const coloredNodes = sk.nodes.map((n) => ({
    name: n.name,
    itemStyle: {
      color: SANKEY_NODE_COLORS[n.name] || "#2563eb",
      borderColor: "#ffffff",
      borderWidth: 1,
    },
  }));

  charts.sankey.setOption({
    tooltip: {
      trigger: "item",
      textStyle:{fontSize:Math.max(14,fontSize-2)},
      formatter: (p) => {
        if (p.dataType === "edge") {
          return `${p.data.source} → ${p.data.target}<br/>人群数量：<b>${p.data.value.toLocaleString()} 人</b>`;
        }
        return `<b>${p.name}</b>：${(p.value || 0).toLocaleString()} 人`;
      },
    },
    series: [
      {
        type: "sankey",
        left: 8,
        right: fontSize*7,
        top: 16,
        bottom: 16,
        nodeWidth: 13,
        nodeGap: 14,
        emphasis: { focus: "adjacency" },
        data: coloredNodes,
        links: sk.links,
        lineStyle: { color: "gradient", curveness: 0.5, opacity: 0.45 },
        label: { color: ink(), fontWeight: 600, fontSize, textBorderColor:panelColor(),textBorderWidth:3 },
      },
    ],
  }, true);
}

const EXPLORE_FIELDS = {
  0: { name: "年龄（岁）", value: (r) => r[0] },
  1: { name: "收缩压（mmHg）", value: (r) => r[1] },
  2: { name: "BMI", value: (r) => r[2] },
  3: { name: "患病状态", value: (r) => r[3] },
  4: { name: "胆固醇等级", value: (r) => r[4] },
  5: { name: "模型风险分（%）", value: (r) => r[5] },
};

function renderExplorer() {
  const fontSize=dashboardLabelSize(charts.explorer.getDom());
  if (!explorerRows.length) {charts.explorer.clear();pointBusy("explorer",false);return;}
  const large=explorerRows.length>largePointThreshold;
  pointBusy("explorer",large);
  const xKey = Number(document.getElementById("explore-x").value);
  const yKey = Number(document.getElementById("explore-y").value);
  const colorKey = Number(document.getElementById("explore-color").value);
  const sizeKey = Number(document.getElementById("explore-size").value);
  const diseaseColors = colorKey === 3;
  const colorValues = [...new Set(explorerRows.map((r) => EXPLORE_FIELDS[colorKey].value(r)))].sort((a,b)=>a-b);
  const palette = diseaseColors ? {0:"#38bdf8",1:"#fb7185"} : {1:"#38bdf8",2:"#fbbf24",3:"#fb7185"};
  const series = colorValues.map((groupValue) => ({
    name: colorKey === 3 ? (groupValue ? "患病" : "未患病") : `胆固醇等级 ${groupValue}`,
    type: "scatter",
    ...pointPerformance(explorerRows.length),
    data: explorerRows.filter((r) => EXPLORE_FIELDS[colorKey].value(r) === groupValue).map((r) => ({
      value: [EXPLORE_FIELDS[xKey].value(r), EXPLORE_FIELDS[yKey].value(r), r[3], r[4], r[5], r[6]],
      symbolSize: Math.max(6, Math.min(22, sizeKey === 4 ? 5 + r[4] * 3 : sizeKey === 2 ? r[2] * .45 : 5 + r[5] * .12)),
    })),
    itemStyle: { color: palette[groupValue] || "#a78bfa", opacity: .72, borderColor: "rgba(255,255,255,.45)", borderWidth: .5 },
    emphasis: { focus: large?"none":"series", itemStyle: { opacity: 1, borderColor: "#fff", borderWidth: 1.5 } },
  }));
  charts.explorer.setOption({
    animation:!large,animationDuration: 450,
    tooltip: { trigger: "item",confine:true,backgroundColor:panelColor(), textStyle:{color:ink(),fontSize:Math.max(14,fontSize-2)}, formatter: (p) => {
      const v=p.value;
      return `<b>${p.seriesName}</b><br/>${EXPLORE_FIELDS[xKey].name}：${v[0]}<br/>${EXPLORE_FIELDS[yKey].name}：${v[1]}<br/>状态：${v[2] ? "患病" : "未患病"}<br/>胆固醇等级：${v[3]}<br/>模型风险分：${v[4]}%<br/>记录 ID：${v[5]}<br/><span style="color:#94a3b8">点击散点可筛选患病状态</span>`;
    }},
    legend: { top: 4, textStyle: { color: ink(), fontSize } },
    grid: { left: 54+fontSize*2, right: 28, top: 48, bottom: 62+fontSize },
    xAxis: { name: EXPLORE_FIELDS[xKey].name, nameLocation: "middle", nameGap: fontSize+17, axisLabel: {color:ink(),fontSize}, nameTextStyle:{color:ink(),fontSize}, splitLine:{lineStyle:{color:dashboardGridColor("rgba(148,163,184,.12)")}}, axisLine:{lineStyle:{color:"#475569"}} },
    yAxis: { name: EXPLORE_FIELDS[yKey].name, nameLocation: "middle", nameGap: Math.max(48,fontSize*2+8), axisLabel: {color:ink(),fontSize}, nameTextStyle:{color:ink(),fontSize}, splitLine:{lineStyle:{color:dashboardGridColor("rgba(148,163,184,.12)")}}, axisLine:{lineStyle:{color:"#475569"}} },
    dataZoom: [{type:"inside"},{type:"slider",height:14,bottom:8,borderColor:"#334155",showDataShadow:!large,textStyle:{color:ink(),fontSize:Math.max(12,fontSize-3)},backgroundColor:panelColor(),fillerColor:"rgba(56,189,248,.16)",...lightZoomStyle()}],
    series,
  }, true);
}

async function exportDashboardReport(){
  if($("btn-export-report").disabled)return;
  const button=$("btn-export-report");
  pdfBusy=true;syncTools();button.textContent="正在生成 PDF…";
  try{
    charts.motion.pause();
    const filters={};
    for(const chip of document.querySelectorAll("#filter-summary .filter-chip:not(.is-default)")){
      const [key,value]=chip.textContent.split("：");
      filters[key]=value.replace("<","小于");
    }
    const overview=aggregates.overview;
    const snapshots=Array.from(document.querySelectorAll(".dashboard-container [data-chart]"),card=>{
      const key=card.dataset.chart;
      const number=card.querySelector(".chart-number")?.textContent;
      const title=card.querySelector(".chart-title, #explorer-title").textContent;
      const detail=key==="terrain"?" · 柱高为模型评分，柱色为样本患病率":
        key==="motion"?" · "+charts.motion.sourceLabel+" · "+$("age-label").textContent:
        ["bubble","explorer"].includes(key)?" · "+sampleStatus(renderedChartData,key==="bubble"?"bubble":"scatter_3d").counts+" · "+sampleStatus(renderedChartData,key==="bubble"?"bubble":"scatter_3d").method:"";
      return chartImage((number?number+"  ":"")+title+detail,charts[key]);
    });
    await exportPdf("dashboard",{filters,overview,charts:snapshots},"CardioViz_大屏分析.pdf");
  }catch(e){showToast("导出失败，"+e.message,"error")}
  finally{pdfBusy=false;button.textContent="导出分析 PDF";syncTools()}
}

initCharts();
window.addEventListener("DOMContentLoaded",()=>{loadDashboard();checkImport()});
$("btn-apply-filter").onclick=loadDashboard;
for(const name of Object.keys(pointKeys)){
  $(name+"-display-form").onsubmit=e=>{e.preventDefault();applyPointDisplay(name);};
  $(name+"-point-mode").onchange=()=>{
    const mode=$(name+"-point-mode").value,input=$(name+"-sample-size");
    input.disabled=mode==="full";
    if(mode==="sample"&&!input.checkValidity())input.value=pointDisplays[name].size;
    applyPointDisplay(name);
  };
}
$("btn-explore-update").onclick=()=>{if(!loading)renderExplorer()};
["explore-x","explore-y","explore-color","explore-size"].forEach(id=>$(id).onchange=()=>{if(!loading)renderExplorer()});
$("btn-export-report").onclick=()=>ready?exportDashboardReport():showToast("正在加载记录");
$("btn-refresh").onclick=()=>refresh();
$("clear-density-region").onclick=()=>{
  riskSelection=null;
  loadDashboard();
};
$("btn-reset-filter").onclick=()=>{
  riskSelection=null;
  charts.terrain.setLevel(1);
  document.querySelectorAll(".dashboard-filter .filter-item select").forEach(el=>el.value="");loadDashboard();
};
$("stream").onclick=toggleStream;
$("compare").onclick=()=>{showDrift();$("drift").scrollIntoView({behavior:"smooth"})};
$("hide-drift").onclick=()=>$("drift").hidden=true;
window.addEventListener("themechange",()=>{
  const views = Object.fromEntries(Object.keys(chartRenderers).map(name=>{
    const option=charts[name].getOption();
    const view={};
    if(option?.dataZoom?.length)view.dataZoom=option.dataZoom.map(({start,end})=>({start,end}));
    if(option?.legend?.length)view.legend=option.legend.map(({selected})=>({selected}));
    return [name,view];
  }));
  charts.terrain.render();
  renderAll();
  for(const [name,view] of Object.entries(views)){
    if(Object.keys(view).length&&!charts[name].getDom().classList.contains("empty"))charts[name].setOption(view);
  }
  if(!$("drift").hidden)showDrift();
});
window.addEventListener("storage",e=>{if(e.key==="cv-import-v3.1"){checkImport();scheduleRefresh()}});
window.addEventListener("resize",()=>driftChart?.resize());
window.addEventListener("pageshow",e=>{if(e.persisted){checkImport();scheduleRefresh()}});
connectLiveUpdates(scheduleRefresh);
