let currentPage = 1;
let pageSize = 15;
let totalRecords = 0;
let selectedIds = new Set();
let currentItems = [];

function openModal(id) {
  document.getElementById(id).classList.add("open");
}

function closeModal(id) {
  document.getElementById(id).classList.remove("open");
}

function updateSelectedUI() {
  document.getElementById("selected-count").textContent = selectedIds.size;
  document.getElementById("btn-batch-delete").disabled = selectedIds.size === 0;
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
    cardio: "q-cardio",
  };
  Object.entries(map).forEach(([k, id]) => {
    const v = document.getElementById(id).value.trim();
    if (v !== "") params.set(k, v);
  });
  return params.toString();
}

async function loadRecords() {
  try {
    const res = await apiFetch(`/api/records?${buildQueryParams()}`);
    totalRecords = res.total;
    currentItems = res.items;
    selectedIds.clear();
    document.getElementById("check-all").checked = false;
    updateSelectedUI();
    renderTable(res.items);
    renderPagination();
    renderManageStats(res.items);
  } catch (err) {
    showToast(`查询失败：${err.message}`, "error");
  }
}

function renderManageStats(items) {
  document.getElementById("manage-total").textContent = totalRecords.toLocaleString();
  const disease = items.filter((r)=>Number(r.cardio)===1).length;
  const healthy = items.length - disease;
  const avgRisk = items.length ? (items.reduce((sum,r)=>sum+Number(r.risk_score||0),0)/items.length).toFixed(1)+"%" : "--";
  document.getElementById("manage-disease").textContent = disease.toLocaleString();
  document.getElementById("manage-healthy").textContent = healthy.toLocaleString();
  document.getElementById("manage-risk").textContent = avgRisk;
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
      <td><input type="checkbox" class="row-check" data-id="${r.id}" /></td>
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
    loadRecords();
  } catch (err) {
    showToast(`保存失败：${err.message}`, "error");
  }
}

async function deleteOne(id) {
  if (!confirm(`确定要删除记录 #${id} 吗？删除后大屏统计将自动更新。`)) return;
  try {
    await apiFetch(`/api/records/${id}`, { method: "DELETE" });
    showToast(`已删除记录 #${id}`, "success");
    loadRecords();
  } catch (err) {
    showToast(`删除失败：${err.message}`, "error");
  }
}

async function batchDelete() {
  const ids = Array.from(selectedIds);
  if (!ids.length) return;
  if (!confirm(`确定要批量删除选中的 ${ids.length} 条记录吗？`)) return;
  try {
    await apiFetch("/api/records/batch-delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    });
    showToast(`已批量删除 ${ids.length} 条记录`, "success");
    loadRecords();
  } catch (err) {
    showToast(`批量删除失败：${err.message}`, "error");
  }
}

async function importCsv() {
  const fileInput = document.getElementById("csv-file");
  const mode = document.getElementById("csv-mode").value;
  if (!fileInput.files.length) {
    showToast("请先选择一个 CSV 文件", "warn");
    return;
  }
  const fd = new FormData();
  fd.append("file", fileInput.files[0]);

  const btn = document.getElementById("btn-do-import");
  btn.disabled = true;
  btn.textContent = "正在导入并计算风险分...";
  try {
    const res = await apiFetch(`/api/records/import-csv?mode=${mode}`, {
      method: "POST",
      body: fd,
    });
    showToast(`成功导入 ${res.imported_count} 条记录，大屏已同步刷新`, "success");
    closeModal("import-modal");
    fileInput.value = "";
    currentPage = 1;
    loadRecords();
  } catch (err) {
    showToast(`导入失败：${err.message}`, "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "开始导入";
  }
}

function previewCsvFile(file) {
  const panel = document.getElementById("csv-preview");
  if (!file) { panel.hidden = true; panel.innerHTML = ""; return; }
  if (file.size > 20 * 1024 * 1024) {
    panel.hidden = false; panel.textContent = "文件超过 20MB，建议先拆分文件再导入。"; return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const lines = String(reader.result || "").replace(/^\uFEFF/,"").split(/\r?\n/).filter(Boolean).slice(0,6);
    const table = document.createElement("table");
    table.className = "csv-preview-table";
    lines.forEach((line, index) => {
      const tr = document.createElement("tr");
      line.split(/[,;]/).slice(0,8).forEach((cell)=>{
        const td = document.createElement(index===0?"th":"td"); td.textContent = cell.trim(); tr.appendChild(td);
      });
      table.appendChild(tr);
    });
    panel.replaceChildren();
    const title = document.createElement("strong"); title.textContent = "文件内容预览（最多显示前 5 条数据）";
    panel.append(title,table);
    panel.hidden = false;
  };
  reader.onerror = () => { panel.hidden=false; panel.textContent="无法读取该文件，请检查文件格式。"; };
  reader.readAsText(file,"UTF-8");
}

document.addEventListener("DOMContentLoaded", () => {
  loadRecords();

  document.getElementById("btn-search").addEventListener("click", () => {
    currentPage = 1;
    loadRecords();
  });

  document.getElementById("btn-reset").addEventListener("click", () => {
    ["q-id", "q-gender", "q-age-group", "q-bp-level", "q-chol", "q-cardio"].forEach(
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

  document.getElementById("check-all").addEventListener("change", (e) => {
    const checked = e.target.checked;
    selectedIds.clear();
    document.querySelectorAll(".row-check").forEach((cb) => {
      cb.checked = checked;
      if (checked) selectedIds.add(Number(cb.dataset.id));
    });
    updateSelectedUI();
  });

  document.getElementById("btn-open-create").addEventListener("click", openCreateModal);
  document.getElementById("btn-save-record").addEventListener("click", saveRecord);
  document.getElementById("btn-batch-delete").addEventListener("click", batchDelete);
  document.getElementById("btn-open-import").addEventListener("click", () => openModal("import-modal"));
  document.getElementById("btn-do-import").addEventListener("click", importCsv);
  document.getElementById("csv-file").addEventListener("change",(e)=>previewCsvFile(e.target.files[0]));
  document.getElementById("btn-export-csv").addEventListener("click", () => {
    window.open(`${API_BASE}/api/records/export/csv`, "_blank");
  });

  connectLiveUpdates(() => {
    loadRecords();
  });
});
