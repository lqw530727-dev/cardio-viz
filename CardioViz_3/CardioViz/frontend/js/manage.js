let currentPage = 1;
let pageSize = 15;
let totalRecords = 0;
let selectedIds = new Set();
let currentItems = [];

function openModal(id) {
  document.getElementById(id).classList.add("open");
}

function closeModal(id) {
  if(id==="import-modal"&&importing)return;
  document.getElementById(id).classList.remove("open");
}

// Only store explicit record IDs, including when all matching pages are selected.
let appliedFilter="", readyToSelect=false, deleting=false;
let selectionTicket=null;
const filterControls=[...document.querySelectorAll(".manage-filter-card input,.manage-filter-card select")];
function filterKey(query=buildQueryParams()){
  const params=new URLSearchParams(query);
  params.delete("page");params.delete("page_size");
  return params.toString();
}
function filterLabel(){
  return filterControls.filter(el=>el.value).map(el=>{
    const name=el.previousElementSibling.textContent.trim();
    return name+" "+(el.selectedOptions?el.selectedOptions[0].textContent:el.value);
  }).join("、")||"全部记录（未筛选）";
}
function updateSelectedUI(){
  const dirty=filterKey()!==appliedFilter;
  const locked=!readyToSelect||deleting||dirty;
  const count=selectedIds.size,matched=totalRecords;
  const all=matched>0&&count===matched;
  const checked=currentItems.filter(r=>selectedIds.has(r.id)).length;
  $("check-all").checked=checked>0&&checked===currentItems.length;
  $("check-all").indeterminate=checked>0&&checked<currentItems.length;
  $("check-all").disabled=locked||!currentItems.length;
  for(const box of document.querySelectorAll(".row-check")){
    box.checked=selectedIds.has(+box.dataset.id);
    box.disabled=locked;
    box.closest("tr").classList.toggle("is-selected",box.checked);
  }
  $("selected-count").textContent=count.toLocaleString();
  $("btn-batch-delete").disabled=locked||!count;
  $("select-matches").disabled=locked||!matched||all;
  $("select-matches").textContent=(appliedFilter?"全选筛选结果":"全选全部记录")+(readyToSelect&&!dirty?"（"+matched.toLocaleString()+"）":"");
  $("clear-selected").disabled=deleting||!count;
  if(!deleting)$("selection-summary").textContent=dirty?"条件已改变，请先查询。":
    !readyToSelect?"正在核对筛选范围…":
    !matched?"没有可选择的记录":all?"已跨页选中所有匹配记录，可逐条取消。":
    count?`已选 ${count.toLocaleString()} 条，其中本页 ${checked} 条。翻页会保留选择。`:"表头只勾选本页，逐条勾选可跨页保留。";
  $("page-size").disabled=deleting||dirty;
  $("btn-prev").disabled=deleting||dirty||currentPage<=1;
  $("btn-next").disabled=deleting||dirty||currentPage*pageSize>=totalRecords;
}
function onFilterEdit(){
  if(filterKey()!==appliedFilter)selectedIds.clear();
  updateSelectedUI();
}
function buildQueryParams() {
  const params = new URLSearchParams();
  params.set("page", String(currentPage));
  params.set("page_size", String(pageSize));
  const map = {
    record_id: "q-id",
    gender: "q-gender",
    age_group: "q-age-group",
    bp_level: "q-bp-level",
    cholesterol: "q-chol",
    cardio: "q-cardio", smoke:"q-smoke",min_age:"q-min",max_age:"q-max",
  };
  Object.entries(map).forEach(([k, id]) => {
    let v = document.getElementById(id).value.trim();
    if(k==="record_id"&&v!=="")v=String(Number(v));
    if (v !== "") params.set(k, v);
  });
  return params.toString();
}

let version=0,importing=false;
async function loadRecords(force=false) {
  const key=++version;
  const query=buildQueryParams();
  if(force)Cohort.invalidate();
  if(filterKey(query)!==appliedFilter)selectedIds.clear();
  appliedFilter=filterKey(query);
  readyToSelect=false;
  updateSelectedUI();
  try {
    const res=await apiFetch("/api/records?"+query);
    if(key!==version)return;
    if(currentPage>1&&!res.items.length){currentPage=1;return loadRecords(force)}
    totalRecords = res.total;
    currentItems = res.items;
    renderTable(res.items);
    renderPagination();
    updateSelectedUI();
    let stats=res.summary;
    if(!stats){
      const rows=Cohort.filter(await Cohort.load(),new URLSearchParams(query));
      if(key!==version)return;
      const v=Cohort.summary(rows);
      stats={...v,total:v.total_count,avg_risk_score:v.avg_risk,healthy_count:v.total_count-v.disease_count};
    }
    if(stats.total!==totalRecords)throw Error("统计已变化，请重新查询");
    $("manage-total").textContent=stats.total.toLocaleString();
    $("manage-disease").textContent=stats.disease_count.toLocaleString();
    $("manage-healthy").textContent="未患病 "+stats.healthy_count.toLocaleString()+" 人";
    $("manage-rate").textContent=totalRecords?stats.disease_rate+"%":"—";
    $("manage-risk").textContent=totalRecords?stats.avg_risk_score+"%":"—";
    $("manage-high").textContent=totalRecords?"高风险 "+stats.high_risk_count.toLocaleString()+" 人 · "+stats.high_risk_rate+"%":"高风险 —";
    readyToSelect=true;
    updateSelectedUI();
  } catch (err) {
    if(key!==version)return;
    for(const id of ["manage-total","manage-healthy","manage-high","manage-disease","manage-rate","manage-risk"])$(id).textContent="—";
    $("selection-summary").textContent="未能核对记录，请重新查询。";
    showToast(`查询失败：${err.message}`, "error");
  }
}

function renderTable(items) {
  const tbody = document.getElementById("table-body");
  if (!items.length) {
    tbody.innerHTML = `<tr><td colspan="15" style="text-align:center; padding:30px; color:#64748b;">暂无符合条件的记录</td></tr>`;
    return;
  }

  const levelMap = { 1: "正常", 2: "偏高", 3: "很高" };
  tbody.innerHTML = items
    .map(
      (r) => `
    <tr>
      <td><input type="checkbox" class="row-check" aria-label="选择记录 #${r.id}" data-id="${r.id}" /></td>
      <td><b>#${r.id}</b></td>
      <td>${r.age_years} 岁</td>
      <td>${r.gender === 2 ? "男" : "女"}</td>
      <td>${r.height}cm / ${r.weight}kg</td>
      <td>${r.bmi}</td>
      <td><b>${r.ap_hi}</b> / ${r.ap_lo}</td>
      <td><span class="badge ${bpBadgeClass(r.bp_level)}">${r.bp_level}</span></td>
      <td>${levelMap[r.cholesterol] || r.cholesterol}</td>
      <td>${levelMap[r.gluc] || r.gluc}</td>
      <td>${r.smoke ? "烟" : "-"} / ${r.alco ? "酒" : "-"} / ${r.active ? "运动" : "久坐"}</td>
      <td>
        <span class="badge ${r.cardio ? "badge-danger" : "badge-safe"}">
          ${r.cardio ? "患病" : "未患病"}
        </span>
      </td>
      <td><span class="badge ${riskBadgeClass(r.risk_score)}">${r.risk_score}%</span></td>
      <td style="color:#64748b; font-size:12px;">${r.updated_at}</td>
      <td>
        <button class="btn btn-sm btn-outline" onclick="openEditModal(${r.id})">编辑</button>
        <button class="btn btn-sm btn-danger" onclick="deleteOne(${r.id})">删除</button>
      </td>
    </tr>`
    )
    .join("");

  tbody.querySelectorAll(".row-check").forEach((cb) => {
    cb.addEventListener("change", () => {
      const id = Number(cb.dataset.id);
      if (cb.checked) selectedIds.add(id);
      else selectedIds.delete(id);
      updateSelectedUI();
    });
  });
}

function renderPagination() {
  const totalPages = Math.max(1, Math.ceil(totalRecords / pageSize));
  document.getElementById("page-info").textContent = `共 ${totalRecords.toLocaleString()} 条记录`;
  document.getElementById("page-num").textContent = `${currentPage} / ${totalPages}`;
  document.getElementById("btn-prev").disabled = currentPage <= 1;
  document.getElementById("btn-next").disabled = currentPage >= totalPages;
}

function openCreateModal() {
  document.getElementById("modal-title").textContent = "新增患者记录";
  document.getElementById("m-id").value = "";
  document.getElementById("record-form").reset();
  openModal("record-modal");
}

function openEditModal(id) {
  const rec = currentItems.find((x) => x.id === id);
  if (!rec) return;
  document.getElementById("modal-title").textContent = `编辑患者记录 #${id}`;
  document.getElementById("m-id").value = rec.id;
  document.getElementById("m-age").value = rec.age_years;
  document.getElementById("m-gender").value = rec.gender;
  document.getElementById("m-height").value = rec.height;
  document.getElementById("m-weight").value = rec.weight;
  document.getElementById("m-ap-hi").value = rec.ap_hi;
  document.getElementById("m-ap-lo").value = rec.ap_lo;
  document.getElementById("m-chol").value = rec.cholesterol;
  document.getElementById("m-gluc").value = rec.gluc;
  document.getElementById("m-smoke").value = rec.smoke;
  document.getElementById("m-alco").value = rec.alco;
  document.getElementById("m-active").value = rec.active;
  document.getElementById("m-cardio").value = rec.cardio;
  openModal("record-modal");
}

async function saveRecord() {
  if(!$("record-form").reportValidity())return;
  const id = document.getElementById("m-id").value;
  const payload = {
    age_years: Number(document.getElementById("m-age").value),
    gender: Number(document.getElementById("m-gender").value),
    height: Number(document.getElementById("m-height").value),
    weight: Number(document.getElementById("m-weight").value),
    ap_hi: Number(document.getElementById("m-ap-hi").value),
    ap_lo: Number(document.getElementById("m-ap-lo").value),
    cholesterol: Number(document.getElementById("m-chol").value),
    gluc: Number(document.getElementById("m-gluc").value),
    smoke: Number(document.getElementById("m-smoke").value),
    alco: Number(document.getElementById("m-alco").value),
    active: Number(document.getElementById("m-active").value),
    cardio: Number(document.getElementById("m-cardio").value),
  };

  if (payload.ap_hi <= payload.ap_lo) {
    showToast("收缩压（高压）必须大于舒张压（低压）！", "error");
    return;
  }

  try {
    if (id) {
      await apiFetch(`/api/records/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      showToast(`记录 #${id} 已更新，可视化大屏已实时同步`, "success");
    } else {
      const created = await apiFetch("/api/records", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      showToast(`已新增记录 #${created.id}，可视化大屏已实时同步`, "success");
    }
    closeModal("record-modal");
    loadRecords(true);
  } catch (err) {
    showToast(`保存失败：${err.message}`, "error");
  }
}

async function deleteOne(id) {
  if (!confirm(`确定要删除记录 #${id} 吗？删除后大屏统计将自动更新。`)) return;
  try {
    await apiFetch(`/api/records/${id}`, { method: "DELETE" });
    showToast(`已删除记录 #${id}`, "success");
    loadRecords(true);
  } catch (err) {
    showToast(`删除失败：${err.message}`, "error");
  }
}

function batchDelete(){
  if(deleting||!readyToSelect||!selectedIds.size||appliedFilter!==filterKey())return;
  const ids=[...selectedIds],all=ids.length===totalRecords;
  selectionTicket={ids,all,filter:appliedFilter,version};
  $("delete-scope").textContent=filterLabel();
  $("delete-detail").textContent=(all?"跨页全选":"手动勾选")+" · 将删除 "+ids.length.toLocaleString()+" 条记录（共匹配 "+totalRecords.toLocaleString()+" 条）。"+
    (ids.length<=8?"编号 "+ids.map(id=>"#"+id).join("、"):"");
  $("delete-submit").textContent="确认删除 "+ids.length.toLocaleString()+" 条";
  $("delete-confirm").showModal();
}
function closeDelete(){
  selectionTicket=null;
  $("delete-confirm").close();
}
async function commitDelete(){
  const ticket=selectionTicket;
  closeDelete();
  if(!ticket||deleting)return;
  const {ids,filter,all}=ticket;
  if(ticket.version!==version||filter!==filterKey()||!readyToSelect){
    showToast("筛选范围已更新，请重新核对选择。","warn");return;
  }
  deleting=true;
  const main=document.querySelector("main");
  main.inert=true;main.setAttribute("aria-busy","true");
  updateSelectedUI();
  let completed=0;
  try{
    $("selection-summary").textContent="正在核对将要删除的记录…";
    const fresh=Cohort.filter(await Cohort.load(true),new URLSearchParams(filter));
    const validIds=new Set(fresh.map(row=>row.id));
    if(ids.some(id=>!validIds.has(id))||(all&&validIds.size!==ids.length)){
      throw Error("匹配记录已变化，请重新核对后操作");
    }
    // Keep each request below the parameter limit of older SQLite builds.
    for(let i=0;i<ids.length;i+=800){
      const batch=ids.slice(i,i+800);
      $("selection-summary").textContent=`正在删除 ${completed.toLocaleString()} / ${ids.length.toLocaleString()} 条…`;
      const result=await apiFetch("/api/records/batch-delete",{
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ids:batch})
      });
      for(const id of batch)selectedIds.delete(id);
      completed+=Number.isInteger(result?.deleted_count)?result.deleted_count:batch.length;
    }
    showToast("已删除 "+completed.toLocaleString()+" 条记录","success");
    currentPage=1;
  }catch(err){
    showToast("已确认删除 "+completed.toLocaleString()+" 条，其余请刷新核对。"+err.message,"error",6500);
  }finally{
    deleting=false;main.inert=false;main.removeAttribute("aria-busy");
    await loadRecords(true);
  }
}

let selectedFile=null,previewKey=0;
$("btn-do-import").disabled=true;
$("generate").onclick=async()=>{
  if(importing||!$("gen-size").reportValidity()||!+$("gen-size").value)return;
  const button=$("generate");button.disabled=true;$("csv-file").disabled=true;$("btn-do-import").disabled=true;
  try {
    const rows=Cohort.generate(await Cohort.load(),+$("gen-size").value,$("gen-type").value==="senior");
    $("csv-file").value="";
    const f=new File([Cohort.toCSV(rows)],"CardioViz_模拟样本_"+rows.length+".csv",{type:"text/csv"});
    await previewCsvFile(f,true);
  }catch(e){showToast(e.message,"error")}finally{button.disabled=false;$("csv-file").disabled=false;$("btn-do-import").disabled=!selectedFile}
};
$("download-gen").onclick=()=>{if(selectedFile)downloadBlob(selectedFile,selectedFile.name)};
async function previewCsvFile(file,generated=false){
  const key=++previewKey,panel=$("csv-preview");
  panel.hidden=true;selectedFile=null;$("download-gen").disabled=true;$("btn-do-import").disabled=true;
  $("file-status").textContent="";
  if(!file)return;
  try{
    if(file.size>20*1024*1024)throw Error("文件超过 20 MB，请拆分后导入");
    const lines=(await file.text()).trim().split(/[\r\n]+/);
    if(key!==previewKey)return;
    const head=lines[0].replace(/"/g,"").split(/[,;]/).map(s=>s.trim().toLowerCase());
    const missing=Cohort.fields.filter(k=>!head.includes(k)&&!(k==="age_years"&&head.includes("age")));
    if(missing.length)throw Error("缺少字段 "+missing.join(", "));
    if(lines.length<2)throw Error("文件没有数据行");
    const indexes=["gender","cholesterol","gluc","smoke","alco","active","cardio"].map(k=>head.indexOf(k));
    for(let row=1;row<lines.length;row++){
      const cells=lines[row].replace(/"/g,"").split(/[,;]/);
      if(indexes.some((idx,i)=>!cells[idx]?.trim()||!Number.isInteger(+cells[idx])||+cells[idx]<(i<3?1:0)||+cells[idx]>[2,3,3,1,1,1,1][i]))
        throw Error("第 "+(row+1)+" 行含无效的性别、分级或生活方式/患病编码，请核对数据字典。");
    }
    const table=document.createElement("table");
    for(const [i,line] of lines.slice(0,6).entries()){
      const tr=table.insertRow();
      for(const v of line.split(/[,;]/)){
        const cell=document.createElement(i===0?"th":"td");cell.textContent=v;tr.append(cell);
      }
    }
    panel.replaceChildren(table);panel.hidden=false;
    $("file-status").textContent=file.name+" · "+(lines.length-1).toLocaleString()+" 条，预览前 5 条"+(generated?" · 模拟数据仅用于课程演示":"");
    $("btn-do-import").disabled=false;$("download-gen").disabled=!generated;selectedFile=file;
  }catch(e){$("file-status").textContent=e.message}
}
async function importCsv(){
  if(!selectedFile||importing||$("generate").disabled)return;
  const mode=$("csv-mode").value;
  if(mode==="replace"&&!confirm("替换会清空全库原始记录。确认已备份并继续？"))return;
  importing=true;
  const btn=$("btn-do-import");
  const controls=[btn,$("csv-file"),$("csv-mode"),$("generate")];
  controls.forEach(el=>el.disabled=true);btn.textContent="正在导入…";
  const fd=new FormData();fd.append("file",selectedFile);
  let committed=false;
  try{
    const before=Cohort.summary(await Cohort.load(true));
    const res=await apiFetch("/api/records/import-csv?mode="+mode,{method:"POST",body:fd});
    committed=true;
    const after=Cohort.summary(await Cohort.load(true));
    localStorage.setItem("cv-import-v3.1",JSON.stringify({before,after,time:Date.now(),count:res.imported_count}));
    showToast(`已导入 ${res.imported_count} 条，可在大屏对比变化`,"success");
  }catch(e){
    showToast(committed?"导入已完成，但未保存对比快照，请勿重复导入。":"导入失败："+e.message,"error");
  }finally{
    importing=false;controls.forEach(el=>el.disabled=false);btn.textContent="开始导入";
    if(committed){
      closeModal("import-modal");$("csv-file").value="";previewCsvFile(null);selectedIds.clear();
      currentPage=1;loadRecords();
    }
  }
}
$("record-form").onsubmit=e=>{e.preventDefault();saveRecord()};
window.addEventListener("pageshow",e=>{if(e.persisted)loadRecords(true)});

document.addEventListener("DOMContentLoaded", () => {
  loadRecords();

  document.getElementById("btn-search").addEventListener("click", () => {
    if(!filterControls.every(el=>el.reportValidity()))return;
    if($("q-min").value&&$("q-max").value&&+$("q-min").value>+$("q-max").value)return showToast("最低年龄不能大于最高年龄","error");
    currentPage = 1;
    loadRecords();
  });

  document.getElementById("btn-reset").addEventListener("click", () => {
    selectedIds.clear();
    ["q-id", "q-gender", "q-age-group", "q-bp-level", "q-chol", "q-cardio","q-min","q-max","q-smoke"].forEach(
      (id) => (document.getElementById(id).value = "")
    );
    currentPage = 1;
    loadRecords();
  });

  document.getElementById("page-size").addEventListener("change", (e) => {
    pageSize = Number(e.target.value);
    currentPage = 1;
    loadRecords();
  });

  document.getElementById("btn-prev").addEventListener("click", () => {
    if (currentPage > 1) {
      currentPage--;
      loadRecords();
    }
  });

  document.getElementById("btn-next").addEventListener("click", () => {
    const totalPages = Math.max(1, Math.ceil(totalRecords / pageSize));
    if (currentPage < totalPages) {
      currentPage++;
      loadRecords();
    }
  });

  $("check-all").onchange=e=>{
    for(const r of currentItems){
      if(e.target.checked)selectedIds.add(r.id);
      else selectedIds.delete(r.id);
    }
    updateSelectedUI();
  };
  $("select-matches").onclick=async()=>{
    if(deleting||!readyToSelect||filterKey()!==appliedFilter)return;
    const ticket=version, filter=appliedFilter;
    readyToSelect=false;updateSelectedUI();
    try{
      const ids=new Set(Cohort.filter(await Cohort.load(true),new URLSearchParams(filter)).map(r=>r.id));
      if(ticket!==version||filter!==filterKey())return;
      if(ids.size!==totalRecords||[...ids].some(id=>!Number.isSafeInteger(id))||currentItems.some(r=>!ids.has(r.id))){
        selectedIds.clear();showToast("筛选结果发生变化，已刷新，请重新选择。");return loadRecords(true);
      }
      selectedIds=ids;
    }catch(e){showToast("全选失败，"+e.message,"error")}
    finally{if(ticket===version){readyToSelect=true;updateSelectedUI()}}
  };
  $("clear-selected").onclick=()=>{selectedIds.clear();updateSelectedUI()};
  $("delete-cancel").onclick=closeDelete;
  $("delete-confirm").oncancel=()=>{selectionTicket=null};
  $("delete-submit").onclick=commitDelete;
  filterControls.forEach(el=>{
    el.addEventListener("input",onFilterEdit);
    el.addEventListener("change",onFilterEdit);
  });
  $("q-id").onkeydown=e=>{if(e.key==="Enter")$("btn-search").click()};
  document.getElementById("btn-open-create").addEventListener("click", openCreateModal);
  document.getElementById("btn-save-record").addEventListener("click", saveRecord);
  document.getElementById("btn-batch-delete").addEventListener("click", batchDelete);
  document.getElementById("btn-open-import").addEventListener("click", () => { $("csv-mode").value="append";openModal("import-modal") });
  document.getElementById("btn-do-import").addEventListener("click", importCsv);
  document.getElementById("csv-file").addEventListener("change",(e)=>previewCsvFile(e.target.files[0]));
  document.getElementById("btn-export-csv").addEventListener("click", () => {
    window.open(`${API_BASE}/api/records/export/csv`, "_blank");
  });

  connectLiveUpdates(() => {
    if(importing||deleting)return;
    if(selectedIds.size){selectedIds.clear();showToast("后台数据已变化，请重新核对选择。")}
    Cohort.invalidate();
    if(filterKey()===appliedFilter)loadRecords(true);
    else updateSelectedUI();
  });
});
