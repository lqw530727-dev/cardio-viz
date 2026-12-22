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
  const box=document.createElement("div"),name=document.createElement("b"),content=document.createElement(role==="user"?"p":"div");
  if(role!=="user")content.className="chat-answer";
  box.className="chat-line "+role;name.textContent=role==="user"?"我的问题":"健康顾问";
  box.append(name,content);$("conversation").append(box);
  return {name,content};
}
// Model replies are untrusted text. The Markdown subset is built only from safe DOM nodes.
const AdvisorMarkdown=(()=>{
  const node=(name,value)=>{
    const el=document.createElement(name);
    if(value!==undefined)el.textContent=value;
    return el;
  };
  const safeURL=value=>{
    if(!/^https?:\/\//i.test(value))return null;
    try {
      const url=new URL(value);
      return url.username||url.password?null:url.href;
    }catch{return null}
  };
  function inline(parent,text,depth=0){
    if(depth>4){parent.append(document.createTextNode(text));return}
    const tokens=/\\([\\\x60*_\[\]()|!])|(\x60+)([^\n]+?)\2|(!?)\[([^\]\n]+)\]\(([^()\s<>"']+)\)|\*\*([^*\n]+)\*\*|__([^_\n]+)__|\*([^*\n]+)\*/g;
    let pos=0;
    for(const m of text.matchAll(tokens)){
      if(m.index>pos)parent.append(document.createTextNode(text.slice(pos,m.index)));
      if(m[1])parent.append(document.createTextNode(m[1]));
      else if(m[2])parent.append(node("code",m[3]));
      else if(m[5]){
        const url=m[4]?null:safeURL(m[6]);
        if(!url)parent.append(document.createTextNode(m[0]));
        else{
          const a=node("a");
          a.href=url;
          a.target="_blank";
          a.rel="noopener noreferrer nofollow";
          inline(a,m[5],depth+1);
          parent.append(a);
        }
      }else{
        const em=node(m[7]||m[8]?"strong":"em");
        inline(em,m[7]||m[8]||m[9],depth+1);
        parent.append(em);
      }
      pos=m.index+m[0].length;
    }
    if(pos<text.length)parent.append(document.createTextNode(text.slice(pos)));
  }
  const heading=line=>line?.match(/^\s{0,3}(#{1,6})(?:\s+|$)(.*)$/);
  const fence=line=>line?.match(/^\s{0,3}(\x60{3,}|~{3,}).*$/);
  const listItem=line=>line?.match(/^([ \t]*)([-+*]|\d{1,7}[.)])\s+(.*)$/);
  const quote=line=>line?.match(/^\s{0,3}>\s?(.*)$/);
  const divider=line=>/^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line||"");
  const indent=s=>s.replace(/\t/g,"    ").length;
  function cells(line){
    if(!line||!line.includes("|"))return null;
    const fields=[];let part="",slashes=false,code=false,count=0;
    for(const ch of line.trim()){
      if(slashes){part+=ch==="|"?"|":"\\"+ch;slashes=false;continue}
      if(ch==="\\"){slashes=true;continue}
      if(ch==="\x60")code=!code;
      if(ch==="|"&&!code){fields.push(part.trim());part="";count++}
      else part+=ch;
    }
    if(slashes)part+="\\";
    fields.push(part.trim());
    if(fields[0]==="")fields.shift();
    if(fields.at(-1)==="")fields.pop();
    return count&&fields.length?fields:null;
  }
  function tableHead(lines,i){
    const names=cells(lines[i]),sep=cells(lines[i+1]);
    if(!names||!sep||names.length!==sep.length||names.length>14||!sep.every(s=>/^:?-{3,}:?$/.test(s)))return null;
    return {names,sep};
  }
  function appendTable(parent,lines,i,header){
    const wrap=node("div"),table=node("table"),thead=node("thead"),tbody=node("tbody");
    wrap.className="advisor-md-table";
    wrap.setAttribute("role","region");
    wrap.setAttribute("aria-label","顾问回复表格");
    wrap.tabIndex=0;
    function row(into,values,isHeader){
      const tr=node("tr");
      values.forEach((text,k)=>{
        const cell=node(isHeader?"th":"td"),align=header.sep[k];
        if(isHeader)cell.scope="col";
        if(align.endsWith(":"))cell.className=align.startsWith(":")?"advisor-md-center":"advisor-md-right";
        inline(cell,text);
        tr.append(cell);
      });
      into.append(tr);
    }
    row(thead,header.names,true);i+=2;
    for(;i<lines.length;i++){
      const values=cells(lines[i]);
      if(!values||values.length!==header.names.length)break;
      row(tbody,values,false);
    }
    table.append(thead,tbody);wrap.append(table);parent.append(wrap);
    return i;
  }
  function list(parent,lines,i,first,depth){
    const ordered=/^\d/.test(first[2]),base=indent(first[1]),el=node(ordered?"ol":"ul");
    if(ordered&&parseInt(first[2],10)!==1)el.start=parseInt(first[2],10);
    let entry;
    while((entry=listItem(lines[i]))&&indent(entry[1])===base&&/^\d/.test(entry[2])===ordered){
      const li=node("li"),body=[entry[3]];i++;
      for(;i<lines.length;i++){
        const val=lines[i];
        if(!val.trim()){
          const next=listItem(lines[i+1]);
          if(next&&indent(next[1])>=base)continue;
          break;
        }
        const lead=(val.match(/^[ \t]*/)||[""])[0];
        if(indent(lead)<=base)break;
        body.push(val.slice(Math.min(val.length,base+2)));
      }
      blocks(li,body,depth+1);
      el.append(li);
      while(!lines[i]?.trim()&&listItem(lines[i+1])&&indent(listItem(lines[i+1])[1])===base)i++;
    }
    parent.append(el);return i;
  }
  function blocks(parent,lines,depth=0){
    if(depth>6){parent.append(node("p",lines.join("\n")));return}
    for(let i=0;i<lines.length;){
      const line=lines[i];
      if(!line.trim()){i++;continue}
      const stop=fence(line);
      if(stop){
        const content=[],mark=stop[1];i++;
        while(i<lines.length){
          const close=lines[i].trim();
          if(close.length>=mark.length&&[...close].every(ch=>ch===mark[0])){i++;break}
          content.push(lines[i++]);
        }
        const pre=node("pre");
        pre.append(node("code",content.join("\n")));parent.append(pre);continue;
      }
      const h=heading(line);
      if(h){
        const title=node("h"+Math.min(6,2+h[1].length));
        inline(title,h[2].replace(/\s+#+\s*$/,""));parent.append(title);i++;continue;
      }
      const header=tableHead(lines,i);
      if(header){i=appendTable(parent,lines,i,header);continue}
      if(divider(line)){parent.append(node("hr"));i++;continue}
      const item=listItem(line);
      if(item){i=list(parent,lines,i,item,depth);continue}
      if(quote(line)){
        const block=node("blockquote"),body=[];
        for(let q;(q=quote(lines[i]));i++)body.push(q[1]);
        blocks(block,body,depth+1);parent.append(block);continue;
      }
      const paragraph=node("p");
      inline(paragraph,line);i++;
      for(;i<lines.length;i++){
        const t=lines[i];
        if(!t.trim()||fence(t)||heading(t)||tableHead(lines,i)||divider(t)||listItem(t)||quote(t))break;
        paragraph.append(node("br"));inline(paragraph,t);
      }
      parent.append(paragraph);
    }
  }
  return text=>{
    const fragment=document.createDocumentFragment();
    blocks(fragment,String(text||"").replace(/\r\n?/g,"\n").split("\n"));
    return fragment;
  };
})();
function renderAnswer(el,text){
  el.replaceChildren(AdvisorMarkdown(text));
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
