// V2 plans are evaluated against the submitted baseline, never a previous plan.
const ranges=[["weight","体重","kg",30,200,.1],["ap_hi","收缩压","mmHg",70,240,1],["ap_lo","舒张压","mmHg",40,150,1]];
// On means the intended behavior: non-smoking, non-drinking, regular activity.
const toggles=[["smoke","戒烟／不吸烟","不吸烟","吸烟"],["alco","戒酒／不饮酒","不饮酒","饮酒"],["active","规律运动","不规律运动","规律运动"]];
const switchOnValue={smoke:0,alco:0,active:1};
function fillHabits(patient){
  for(const [k] of toggles)$("sim-"+k).checked=Number(patient[k])===switchOnValue[k];
}
function habitValue(k){
  return $("sim-"+k).checked?switchOnValue[k]:1-switchOnValue[k];
}
const metabolic=[["cholesterol","胆固醇"],["gluc","血糖"]];
const levels=["正常","偏高","很高"];
let simRequest,planRequest;
function stopPlan(){
  search++;planning=false;planRequest?.abort();
  $("plan").textContent="一键规划最小代价降险方案";
}
function invalidatePlans(){
  stopPlan();plans=[];$("plans").replaceChildren();$("plan-status").textContent="";
  resetConversation();syncActions();
}
function initSimulation(){
  $("fixed-info").textContent=(example?"示例":"个人")+"原始评估　"+base.age_years+" 岁 · "+(base.gender===1?"女性":"男性")+" · "+base.height+" cm（年龄、性别、身高保持不变）";
  $("ranges").replaceChildren(...ranges.map(([k,label,unit,min,max,step])=>{
    const el=document.createElement("div");
    el.className="inset";
    const anchor=(base[k]-min)/(max-min)*100;
    el.innerHTML='<div class="row"><label for="sim-'+k+'">'+label+' ('+unit+')</label><small>原值 '+base[k]+' '+unit+'</small></div>'+
      '<strong id="read-'+k+'"></strong><div class="range-wrap" style="--anchor:'+anchor+'%"><output id="diff-'+k+'"></output>'+
      '<input type="range" id="sim-'+k+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+base[k]+'"></div>'+
      '<div class="row"><small>'+min+' '+unit+'</small><small>'+max+' '+unit+'</small></div>';
    return el;
  }));
  $("metabolic").replaceChildren(...metabolic.map(([k,label])=>{
    const el=document.createElement("label");
    el.className="inset";
    el.innerHTML=label+' <small>原值 '+levels[base[k]-1]+'</small><select id="sim-'+k+'" aria-label="模拟'+label+'"></select>';
    const select=el.querySelector("select");
    levels.forEach((s,i)=>select.add(new Option(s,i+1)));
    select.value=base[k];
    return el;
  }));
  $("habits").replaceChildren(...toggles.map(([k,label,no,yes])=>{
    const el=document.createElement("label");
    el.className="row inset";
    const onLabel=switchOnValue[k]?yes:no;
    el.innerHTML='<span class="habit-name">'+label+'</span><input type="checkbox" role="switch" id="sim-'+k+'" aria-label="模拟'+onLabel+'" aria-describedby="read-'+k+'">'+
      '<span class="habit-values"><strong id="read-'+k+'"></strong></span>';
    return el;
  }));
  fillHabits(base);
  for(const [k] of [...ranges,...metabolic,...toggles])$("sim-"+k).oninput=()=>queueSimulation();
  $("plans").replaceChildren();$("plan-status").textContent="";
  $("target").value=Math.max(5,Math.min(40,Math.floor(baseline.risk_probability*.75)));
  readSimulation();
}
function readSimulation(){
  const p={...base};
  for(const [k,,unit] of ranges){
    const el=$("sim-"+k),v=p[k]=+el.value;
    const pos=(v-el.min)/(el.max-el.min)*100+"%";
    el.style.setProperty("--fill",pos);
    $("diff-"+k).style.left="clamp(36px, "+pos+", 100% - 36px)";
    $("diff-"+k).textContent=signed(v-base[k])+" "+unit;
    $("read-"+k).textContent=v+" "+unit+(k==="weight"?" · BMI "+(v/(p.height/100)**2).toFixed(1):"");
  }
  for(const [k] of metabolic)p[k]=+$("sim-"+k).value;
  for(const [k,,no,yes] of toggles){
    p[k]=habitValue(k);
    $("read-"+k).textContent="模拟"+(p[k]?yes:no)+"（原"+(base[k]?yes:no)+"）";
  }
  return p;
}
function queueSimulation(chosen=null){
  clearTimeout(timer);simRequest?.abort();
  const seq=++revision,p=readSimulation();
  simResult=null;resultReady=false;resetConversation();syncActions();
  $("benefit").className="notice";
  $("saved-tip").textContent="当前图表为上一次完成的评估";
  for(const btn of $("plans").children){
    btn.classList.toggle("selected",btn===chosen);
    btn.setAttribute("aria-pressed",String(btn===chosen));
  }
  if(p.ap_hi<=p.ap_lo){
    $("benefit").textContent="收缩压必须大于舒张压，请调整后查看模拟。";
    $("benefit").classList.add("rise");return;
  }
  $("benefit").textContent="正在对照原始评估试算…";
  timer=setTimeout(async()=>{
    simRequest=new AbortController();
    try{
      const res=await apiFetch("/api/predict/simulate",jsonBody({baseline:base,simulated:p},simRequest.signal));
      if(seq!==revision)return;
      simResult=res;resultReady=true;
      renderResult(res.simulated);syncActions();
    }catch(e){
      if(seq!==revision||e.name==="AbortError")return;
      $("benefit").textContent="模拟未更新，"+e.message;
      $("benefit").classList.add("rise");
      $("saved-tip").textContent="保留上一次评估，请重新调整或重置";
    }
  },chosen?0:200);
}
function planCard(item,i,hit){
  const btn=document.createElement("button");
  btn.type="button";btn.className="plan-card";btn.setAttribute("aria-pressed","false");
  const title=document.createElement("span"),score=document.createElement("b"),changes=document.createElement("small");
  title.textContent="方案 "+String.fromCharCode(65+i)+" · "+item.strategy_tag+" · "+item.effort_score+" 分";
  score.textContent=pct(item.new_risk);
  changes.textContent=(hit?(i?"已达标":"最低代价"):"未达到目标")+"　"+item.changes.join(" · ");
  btn.append(title,score,changes);
  btn.onclick=()=>{
    const p=item.target_params;
    if(["height","gender","age_years"].some(k=>p[k]!==base[k])||p.smoke>base.smoke||p.alco>base.alco||p.active<base.active)return showToast("方案与原始评估不符，请重新规划","error");
    for(const [k] of [...ranges,...metabolic])$("sim-"+k).value=p[k];
    fillHabits(p);
    queueSimulation(btn);
    $("benefit").scrollIntoView({behavior:"smooth",block:"nearest"});
  };
  return btn;
}
$("target").oninput=invalidatePlans;
$("plan").onclick=async()=>{
  const status=$("plan-status");
  if(planning){invalidatePlans();status.textContent="已停止规划";return}
  if(!$("target").reportValidity())return;
  invalidatePlans();
  const seq=++search;
  planning=true;planRequest=new AbortController();syncActions();
  $("plan").textContent="停止规划";status.textContent="正在搜索可行的指标组合…";
  try{
    const res=await apiFetch("/api/predict/counterfactual",jsonBody({patient:base,target_risk:+$("target").value,max_plans:3},planRequest.signal));
    if(seq!==search)return;
    plans=res.plans||[];
    status.textContent=res.already_achieved?"基线已达到目标，无需改动。":!plans.length?"没有可行的候选方案。":
      res.reached_target?"已找到 "+plans.length+" 套达标方案，点击卡片对照基线。":"当前候选均未达标，以下按模型风险从低到高展示。";
    $("plans").replaceChildren(...plans.map((p,i)=>planCard(p,i,res.reached_target)));
  }catch(e){if(seq===search)status.textContent="规划失败，"+e.message}
  finally{if(seq===search){stopPlan();syncActions()}}
};
