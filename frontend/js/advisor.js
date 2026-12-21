// The one advisor panel belongs to the current assessment revision.
const chat={history:[],controller:null,status:null,context:0,checking:false};
const sampleNotes={
  low:"示例记录为不吸烟、规律运动，血压 112/72 mmHg。可在模拟模式中改变运动状态，比较模型分数和 SHAP 贡献。",
  high:"示例记录为吸烟、缺乏规律运动，血压 156/96 mmHg。可分别试算戒烟和规律运动，再对比组合方案。"
};
function expandAdvisor(open){
  $("advisor-body").hidden=!open;
  $("advisor-toggle").textContent=open?"收起顾问":"展开顾问";
  $("advisor-toggle").setAttribute("aria-expanded",String(open));
}
$("advisor-toggle").onclick=()=>expandAdvisor($("advisor-body").hidden);
function showSummary(valid){
  const preview=example&&!simResult;
  $("advice-kind").textContent=valid?(preview?"示例建议":simulation?"模拟结果 · 本地规则摘要":"健康管理建议 · 本地规则摘要"):"健康管理建议";
  const notes=!valid?["完成评估后，将在这里显示对应建议。"]:preview?
    [sampleNotes[example],...current.advice.slice(0,2)]:current.advice;
  $("advice-list").replaceChildren(...notes.map(note=>{
    const li=document.createElement("li");li.textContent=note;return li;
  }));
}
function updateAdvisor(valid=resultReady&&!planning){
  const busy=!!chat.controller,online=!!chat.status?.configured;
  showSummary(resultReady);
  $("advisor-context").textContent=valid?
    (example?"示例":"个人评估")+" · 基线 "+pct(baseline.risk_probability)+(simulation?" → 模拟 "+pct(current.risk_probability):"")+(plans.length?" · "+plans.length+" 套方案":""):
    "请先完成评估或等待试算结束";
  $("ask").disabled=!busy&&(!valid||chat.checking);
  $("ask").textContent=busy?"停止回复":online?"发送问题":chat.status?"查看离线解读":"重试连接";
  $("generate-advice").hidden=!online||!valid||!!example;
  $("generate-advice").disabled=busy||chat.checking;
  $("question").disabled=busy||!valid||chat.checking;
  $("question").hidden=!online;
  document.querySelector(".quick-asks").hidden=!online;
  for(const btn of document.querySelectorAll(".quick-asks button"))btn.disabled=busy||!valid||chat.checking;
  $("clear-chat").disabled=!chat.history.length&&!busy&&!chat.checking&&!$("conversation").childElementCount;
  $("advisor-disclosure").textContent=online?
    "每次发送前均需确认。评估指标、预测、模拟、方案和最近对话将发往所配置的模型服务，请勿填写身份信息。":
    chat.status?"未配置在线模型。上方建议可直接阅读，离线解读仅基于原始评估。":"暂未连接顾问服务，仍可查看已有的本地摘要。";
  $("advisor-status").textContent=online?"在线模型 · "+chat.status.model:chat.status?"离线规则":"服务未连接";
}
async function checkAdvisor(){
  try{chat.status=await apiFetch("/api/ai/status")}
  catch{chat.status=null}
  updateAdvisor();
}
function resetConversation(){
  chat.context++;
  chat.controller?.abort();chat.controller=null;chat.history=[];chat.checking=false;
  $("conversation").replaceChildren();$("question").value="";
}
function message(role){
  const box=document.createElement("div"),name=document.createElement("b"),content=document.createElement("p");
  box.className="chat-line "+role;name.textContent=role==="user"?"我的问题":"健康顾问";
  box.append(name,content);$("conversation").append(box);
  return {name,content};
}
function renderAnswer(el,text){
  const parts=text.split(/\*\*([^*\n]+)\*\*/g);
  el.replaceChildren(...parts.map((str,i)=>{
    if(i%2===0)return document.createTextNode(str);
    const b=document.createElement("strong");b.textContent=str;return b;
  }));
  const log=$("conversation");log.scrollTop=log.scrollHeight;
}
async function streamReply(body,signal,onText){
  const res=await request("/api/ai/advisor/stream",jsonBody(body,signal));
  const reader=res.body.getReader(),decoder=new TextDecoder();
  let buffer="",reply="",source="llm",done=false;
  function accept(event){
    const payload=event.split(/\r?\n/).filter(line=>line.startsWith("data:")).map(line=>line.slice(5).trim()).join("\n");
    if(!payload)return;
    const part=JSON.parse(payload);
    if(part.source==="fallback"&&source!=="fallback")reply="";
    source=part.source||source;
    reply+=part.delta||"";
    onText(reply,source);done=!!part.done;
  }
  try{
    while(!done){
      const chunk=await reader.read();
      buffer+=decoder.decode(chunk.value,{stream:!chunk.done});
      const events=buffer.split(/\r?\n\r?\n/);buffer=events.pop();
      for(const event of events)accept(event);
      if(chunk.done){if(buffer.trim())accept(buffer);break}
    }
    if(!done||!reply)throw Error("回复不完整，请重新发送。");
    return {reply,source};
  }finally{await reader.cancel().catch(()=>{})}
}
$("clear-chat").onclick=()=>{resetConversation();updateAdvisor()};
for(const b of document.querySelectorAll(".quick-asks button"))b.onclick=()=>{
  $("question").value=b.textContent;$("question").focus();
};
$("advisor-form").onsubmit=e=>{e.preventDefault();sendAdvice(false)};
$("generate-advice").onclick=()=>sendAdvice(true);
async function sendAdvice(structured){
  if(chat.controller){chat.controller.abort();return}
  if(!resultReady||planning||chat.checking)return;
  const previous=chat.status,token=chat.context,seq=revision;
  chat.checking=true;updateAdvisor();
  await checkAdvisor();
  if(token!==chat.context||seq!==revision)return;
  chat.checking=false;updateAdvisor();
  if(!previous||!chat.status||chat.status.configured!==previous.configured||chat.status.model!==previous.model||!resultReady||planning||chat.controller)return;
  const online=chat.status.configured;
  if(structured&&(!online||example))return;
  const question=structured?
    "请根据本次评估"+(simulation?"及当前模拟与原始基线的差异":"")+"，分为「指标解读」「可讨论的生活方式」「复查时可向医生提出的问题」三段给出简短建议，标明不确定性，不做诊断或开药。":
    online?$("question").value.trim():"";
  if(online&&!question)return $("question").focus();
  if(online&&!confirm("本次将向后端配置的 "+chat.status.model+" 发送评估指标、预测、相关模拟与方案、问题及最近对话。请确认已去除个人身份信息，是否继续？"))return;
  if(!online)resetConversation();
  const body={...resultPayload(),history:chat.history.slice(-8),question:question||null};
  const controller=chat.controller=new AbortController();
  if(question)message("user").content.textContent=structured?"生成本次评估的 AI 建议":question;
  const box=message("assistant");box.content.textContent="正在生成解读…";
  if(!structured)$("question").value="";
  updateAdvisor();
  const write=(text,source)=>{
    if(chat.controller!==controller||controller.signal.aborted)return;
    box.name.textContent=source==="fallback"?"离线规则解读":structured?"AI 建议":"AI 健康顾问";
    if(source==="fallback"){
      const start=text.indexOf("综合模型评估");
      text=start>=0?text.slice(start):"在线回复不可用，请参考上方本地规则摘要。";
      if(simulation)text="以下为原始评估的规则摘要，未纳入模拟结果。\n\n"+text;
    }
    renderAnswer(box.content,text);
  };
  try{
    const result=online?await streamReply(body,controller.signal,write):
      await apiFetch("/api/ai/advisor",jsonBody(body,controller.signal));
    if(chat.controller!==controller)return;
    if(controller.signal.aborted)throw Error();
    write(result.reply,result.source);
    if(result.source==="llm"&&question)chat.history.push({role:"user",content:question},{role:"assistant",content:result.reply});
  }catch(err){
    if(chat.controller!==controller)return;
    box.content.textContent=controller.signal.aborted?"已停止回复。":"暂时无法生成回复。"+err.message;
    if(!structured)$("question").value=question;
  }finally{if(chat.controller===controller){chat.controller=null;updateAdvisor()}}
}
checkAdvisor();
