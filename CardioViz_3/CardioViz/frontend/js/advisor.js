// Keep conversation history in memory, scoped to a single completed assessment.
const chat={history:[],controller:null,status:null};
function updateAdvisor(valid=resultReady&&!planning){
  const busy=!!chat.controller, online=chat.status?.configured;
  $("advisor-context").textContent=valid?
    (example?"示例":"当前评估")+" · 基线 "+pct(baseline.risk_probability)+(simulation?" → 模拟 "+pct(current.risk_probability):"")+(plans.length?" · "+plans.length+" 套方案":""):
    "请先完成评估或等待试算结束";
  $("ask").disabled=!busy&&!valid;
  $("ask").textContent=busy?"停止回复":online?"发送问题":chat.status?"查看离线解读":"重试连接";
  $("question").disabled=busy||!valid;
  $("question").hidden=!online;
  document.querySelector(".quick-asks").hidden=!online;
  $("clear-chat").disabled=!chat.history.length&&!busy&&!$("conversation").childElementCount;
  $("advisor-disclosure").textContent=online?
    "发送时会将评估指标、预测、模拟、方案和最近对话转交后端配置的模型服务。请勿填写身份信息。":
    chat.status?"未配置在线模型。离线模式根据基线和规则生成摘要，不提供自由问答。":"无法读取顾问状态，请确认 V2 服务可用。";
  $("advisor-status").textContent=online?"在线模型 · "+chat.status.model:chat.status?"离线规则":"服务未连接";
}
async function checkAdvisor(){
  try{chat.status=await apiFetch("/api/ai/status")}
  catch{chat.status=null}
  updateAdvisor();
}
function resetConversation(){
  chat.controller?.abort();chat.controller=null;chat.history=[];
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
$("advisor-form").onsubmit=async e=>{
  e.preventDefault();
  if(chat.controller){chat.controller.abort();return}
  if(!resultReady||planning)return;
  if(!chat.status)return checkAdvisor();
  const previous=chat.status;
  await checkAdvisor();
  if(!chat.status||chat.status.configured!==previous.configured||chat.status.model!==previous.model||!resultReady||planning||chat.controller)return;
  const online=chat.status.configured,question=online?$("question").value.trim():"";
  if(online&&!question)return $("question").focus();
  if(online&&!confirm("本次将向后端配置的 "+chat.status.model+" 发送评估指标、预测、相关模拟与方案、问题及最近对话。请确认已去除个人身份信息，是否继续？"))return;
  if(!online)resetConversation();
  const body={...resultPayload(),history:chat.history.slice(-8),question:question||null};
  const controller=chat.controller=new AbortController();
  if(question)message("user").content.textContent=question;
  const box=message("assistant");box.content.textContent="正在生成解读…";
  $("question").value="";updateAdvisor();
  const write=(text,source)=>{
    if(chat.controller!==controller)return;
    box.name.textContent=source==="fallback"?"离线规则解读":"AI 健康顾问";
    if(source==="fallback"){
      const start=text.indexOf("综合模型评估");
      if(start>=0)text=text.slice(start);
      if(simulation)text="以下为原始评估的规则摘要，未纳入模拟结果。\n\n"+text;
    }
    renderAnswer(box.content,text);
  };
  try{
    const result=online?await streamReply(body,controller.signal,write):
      await apiFetch("/api/ai/advisor",jsonBody(body,controller.signal));
    if(chat.controller!==controller)return;
    write(result.reply,result.source);
    if(result.source==="llm"&&question)chat.history.push({role:"user",content:question},{role:"assistant",content:result.reply});
  }catch(err){
    if(chat.controller!==controller)return;
    box.content.textContent=controller.signal.aborted?"已停止回复。":"暂时无法生成回复。"+err.message;
    $("question").value=question;
  }finally{if(chat.controller===controller){chat.controller=null;updateAdvisor()}}
};
checkAdvisor();
