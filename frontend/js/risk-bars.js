class RiskBinChart {
  constructor(onSelect) {
    this.el = $("bar-plot");
    this.rims = $("bar-rims");
    this.empty = $("bar-empty");
    this.rotateButton = $("land-spin");
    this.videoButton = $("bars-video");
    this.anchorButton = $("risk-anchor");
    this.levelButtons = [...document.querySelectorAll("[data-risk-level]")];
    this.level = 1;
    this.compareMode = false;
    this.compareCell = null;
    this.comparisonContext = new URLSearchParams();
    this.comparisonFresh = false;
    this.loading = false;
    this.onSelect = onSelect;
    this.chart = echarts.init(this.el);
    this.chart.on("rendered", () => this.drawRims());
    this.setRotation(!matchMedia("(prefers-reduced-motion: reduce)").matches);
    this.levelButtons.forEach(button => {
      button.onclick = () => this.setLevel(Number(button.dataset.riskLevel));
    });
    this.anchorButton.onclick = () => this.setComparisonMode(!this.compareMode);
    this.rotateButton.onclick = () => this.setRotation(!this.rotating);
    this.videoButton.onclick = () => this.exportVideo();
    this.chart.on("click", {seriesType:"bar3D"}, ({value}) => {
      if (this.loading || !this.data || !value || !value[4]) return;
      const x = Number(value[0]), y = Number(value[1]);
      const pp = this.data.pp_bins[x], bmi = this.data.bmi_bins[y];
      if (!pp || !bmi) return;
      if (this.compareMode) {
        if (!this.comparisonFresh) return;
        this.compareCell = {x,y};
        if (this.rotating) this.setRotation(false);
        this.render();
      } else {
        this.onSelect({pp,bmi,level:this.level});
      }
    });
    $("risk-palette").style.background = "linear-gradient(90deg," + RiskScale.stops.join(",") + ")";
  }

  resize() {
    this.chart.resize();
    if (this.initialized && this.axisFontSize !== this.labelSize()) {
      this.chart.setOption({
        ...this.axes(),
        tooltip:{textStyle:{fontSize:this.detailLabelSize()}},
        series:[{id:"risk-marker",label:{fontSize:this.detailLabelSize()}}]
      });
    }
    this.drawRims();
  }

  labelSize() {
    if (this.el.closest(".chart-fullscreen-panel")) return dashboardLabelSize(this.el);
    const width = this.el.clientWidth;
    return width < 480 ? 13 : width < 900 ? 15 : 18;
  }

  detailLabelSize() {
    return this.el.closest(".chart-fullscreen-panel") ? dashboardLabelSize(this.el) - 2 : 12;
  }
  getDataURL(options) {
    const plot = this.chart.renderToCanvas(options);
    this.drawRims();
    const output = document.createElement("canvas");
    output.width = plot.width;
    output.height = plot.height;
    const context = output.getContext("2d");
    context.drawImage(plot, 0, 0);
    context.drawImage(this.rims, 0, 0, output.width, output.height);
    return output.toDataURL("image/png");
  }

  get activeLayer() {
    return this.data?.layers.find(item=>item.level===this.level);
  }

  // Preserve original drawing/video API; focus means a chosen local comparison cell.
  get focused() { return this.compareMode && !!this.compareCell; }

  setComparisonMode(enabled) {
    if (enabled === this.compareMode) return;
    this.compareMode = enabled;
    this.compareCell = null;
    if (enabled && this.rotating) this.setRotation(false);
    this.render();
  }

  setLoading(loading) {
    this.loading = loading;
    if (loading) this.comparisonFresh = false;
    this.syncComparisonControls();
    this.renderComparison();
  }

  syncComparisonControls() {
    this.anchorButton.disabled = !this.compareMode && (!this.activeLayer || !this.comparisonFresh || this.loading);
    this.anchorButton.setAttribute("aria-pressed", String(this.compareMode));
    this.anchorButton.textContent = this.compareMode ? "退出三档对照" : "三档对照";
    this.anchorButton.title = this.compareMode ? "退出对照，恢复点击柱体联动筛选" : "进入对照模式，点击柱体只比较同区间三档胆固醇";
    this.videoButton.disabled = this.recording || !this.activeLayer?.total ||
      (this.compareMode && (!this.comparisonFresh || this.loading));
  }

  comparisonLabel() {
    if (!this.focused || !this.data) return "";
    const {x,y} = this.compareCell;
    const pp = this.data.pp_bins[x], bmi = this.data.bmi_bins[y];
    return pp && bmi ? `脉压差 ${pp.label} mmHg × BMI ${bmi.label}` : "";
  }

  comparisonScope() {
    const q = this.comparisonContext;
    const rows = [
      ["gender","性别",{"1":"女性","2":"男性"}],
      ["age_group","年龄段"],
      ["bp_level","综合血压"],
      ["systolic_bin","收缩压",{"0":"<120","1":"120–139","2":"140–159","3":"160–179","4":"≥180"}],
      ["smoke","吸烟",{"0":"不吸烟","1":"吸烟"}],
      ["cardio","患病状态",{"0":"未患病","1":"患病"}]
    ];
    const conditions = rows.filter(([key])=>q.has(key)).map(([key,name,map])=>
      `${name}：${map?.[q.get(key)] ?? q.get(key)}`);
    return "其他筛选：" + (conditions.join(" · ") || "全部") +
      "。对照保留三档胆固醇，以本次选格为准，不受全局胆固醇及原圈选限制；不改全局筛选。";
  }

  async exportVideo() {
    const layer = this.activeLayer;
    if (!layer?.total || this.recording || (this.compareMode && (!this.comparisonFresh || this.loading))) return;
    this.recording = this.videoButton.disabled = true;
    this.videoButton.textContent = "正在录制…";
    try {
      const video = await recordRiskVideo(this, layer.label);
      const extension = video.type.startsWith("video/mp4") ? "mp4" : "webm";
      downloadBlob(video, "脉压差与BMI风险分布-" + layer.label + "." + extension);
      showToast("已生成旋转视频","success");
    } catch (error) {
      showToast(error.message || "旋转视频导出失败","error");
    } finally {
      this.recording = false;
      this.syncComparisonControls();
      this.videoButton.textContent = "导出旋转视频";
    }
  }

  drawRims(chart = this.chart, rims = this.rims, motion = this.rimMotion, focused = this.focused, dark = isDark()) {
    const width = chart.getWidth(), height = chart.getHeight();
    if (!width || !height) return;
    const ratio = Math.min(2, chart.getDevicePixelRatio());
    const pixelsWide = Math.round(width * ratio), pixelsHigh = Math.round(height * ratio);
    if (rims.width !== pixelsWide) rims.width = pixelsWide;
    if (rims.height !== pixelsHigh) rims.height = pixelsHigh;
    const context = rims.getContext("2d");
    context.setTransform(pixelsWide / width, 0, 0, pixelsHigh / height, 0, 0);
    context.clearRect(0, 0, width, height);
    const model = chart.getModel();
    const camera = model?.getSeriesByIndex(0)?.coordinateSystem?.viewGL?.camera;
    if (!camera) return;

    // Project the actual GL layout to keep the rim on the glass while the camera moves.
    const view = camera.viewMatrix.array, projection = camera.projectionMatrix.array;
    const project = (x, y, z) => [
      width * .5 * (1 + projection[12] + projection[0] * (view[0]*x + view[4]*y + view[8]*z + view[12])),
      height * .5 * (1 - projection[13] - projection[5] * (view[1]*x + view[5]*y + view[9]*z + view[13]))
    ];
    const sx = Math.sign(view[2]) || 1, sz = Math.sign(view[10]) || 1;
    const corners = [[sx,sz],[-sx,sz],[-sx,-sz],[sx,-sz]];
    const bars = [];
    model.eachSeriesByType("bar3D", series => {
      const data = series.getData();
      const index = series.seriesIndex;
      const progress = motion.progress[index];
      const worldHeight = model.getComponent("grid3D").get("boxHeight");
      for (let i = 0; i < data.count(); i++) {
        const layout = data.getItemLayout(i);
        if (!layout) continue;
        const [[x,y,z], , [barWidth,barHeight,barDepth]] = layout;
        const {id,value,itemStyle:{opacity}} = data.getRawDataItem(i);
        const previousHeight = progress < 1 ? motion.from.get(id) * worldHeight / 100 : barHeight;
        const top = y + previousHeight + (barHeight - previousHeight) * progress;
        const rectangle = level => corners.map(([dx,dz]) =>
          project(x + dx * barWidth / 2, level, z + dz * barDepth / 2));
        bars.push({
          base:rectangle(y),cap:rectangle(top),rgb:RiskScale.rgb(value[3]),
          depth:view[2]*x + view[10]*z,opacity,
          weight:focused ? (opacity > .9 ? 1 : .23) : (value[4] < 30 ? .43 : .9)
        });
      }
    });
    const tint = dark ? 255 : 19;
    context.lineCap = context.lineJoin = "round";
    bars.sort((a,b) => a.depth - b.depth);
    for (const {base,cap,rgb,opacity,weight} of bars) {
      // Match the occlusion of rear outlines to the opacity of the nearer face.
      context.globalCompositeOperation = "destination-out";
      context.fillStyle = `rgba(0,0,0,${opacity})`;
      context.fill(this.rimPath([base[1],base[0],base[3],cap[3],cap[2],cap[1]], true));
      context.globalCompositeOperation = "source-over";

      const sides = this.rimPath([cap[1],base[1],base[0],base[3],cap[3]]);
      sides.moveTo(...base[0]);
      sides.lineTo(...cap[0]);
      const top = this.rimPath(cap, true);
      context.shadowColor = `rgba(${rgb.join(",")},${weight * .78})`;
      context.shadowBlur = 5 * ratio;
      context.strokeStyle = `rgba(${rgb.map(channel => Math.round(channel * .74 + tint * .26)).join(",")},${weight * .88})`;
      context.lineWidth = 1.12;
      context.stroke(sides);
      context.strokeStyle = `rgba(${rgb.map(channel => Math.round(channel * .59 + tint * .41)).join(",")},${weight})`;
      context.lineWidth = 1.44;
      context.stroke(top);
      context.shadowBlur = 0;
    }
  }

  rimPath(points, close = false) {
    const path = new Path2D();
    path.moveTo(...points[0]);
    for (const point of points.slice(1)) path.lineTo(...point);
    if (close) path.closePath();
    return path;
  }

  setRotation(on) {
    this.rotating = on;
    this.rotateButton.textContent = on ? "暂停旋转" : "开启旋转";
    this.rotateButton.setAttribute("aria-pressed", String(on));
    if (this.initialized) this.chart.setOption({grid3D:{viewControl:{autoRotate:on}}});
  }

  setLevel(level) {
    if (this.level === level) return;
    this.level = level;
    this.render(true);
  }

  update(data, context) {
    this.data = data;
    this.comparisonContext = new URLSearchParams(context);
    this.comparisonFresh = !!data;
    this.render();
  }

  formatScore(value) { return value == null ? "—" : value.toFixed(2); }

  tooltip({value}) {
    if (!value || !value[4]) return "";
    const [x,y,score,prevalence,n,cases,diff] = value;
    const pp = this.data.pp_bins[x], bmi = this.data.bmi_bins[y];
    const delta = (diff > 0 ? "+" : "") + diff.toFixed(2);
    return [
      "<strong>脉压差 " + pp.label.replace("<","&lt;") + " mmHg · BMI " + bmi.label.replace("<","&lt;") + "</strong>",
      "平均模型评分　<b>" + this.formatScore(score) + " 分</b>",
      "样本患病率　<b>" + this.formatScore(prevalence) + "%</b>",
      "差值（评分 − 患病率）　" + delta + " 个百分点",
      "样本 " + n.toLocaleString() + " 人 · 患病 " + cases.toLocaleString() + " 人",
      ...(n < 30 ? ["<em>低样本格，仅供参考</em>"] : [])
    ].join("<br>");
  }

  axes() {
    const axisColor = isDark() ? "#86a8c4" : "#57748d";
    const mesh = isDark() ? "#365571" : "#8aa8bf";
    this.axisFontSize = this.labelSize();
    const axis = {
      axisLabel:{color:ink(),fontSize:this.axisFontSize,fontWeight:600,interval:0,margin:9},
      axisLine:{lineStyle:{color:axisColor,opacity:.78}},
      axisTick:{show:false},
      splitLine:{show:true,lineStyle:{color:mesh,width:1,opacity:isDark()?.5:.76}},
      axisPointer:{show:false}
    };
    const ppTicks=this.data.pp_bins.map(bin=>bin.min===null||bin.max===null?bin.label:String(bin.min));
    const bmiTicks=this.data.bmi_bins.map(bin=>String(bin.min));
    return {
      xAxis3D:{...axis,type:"category",name:"",data:ppTicks},
      yAxis3D:{...axis,type:"category",name:"",data:bmiTicks},
      zAxis3D:{...axis,type:"value",name:"",min:0,max:100,interval:25,
        axisLabel:{...axis.axisLabel,margin:this.el.closest(".chart-fullscreen-panel")?(isDark()?17:36):(isDark()?9:15)}}
    };
  }

  baseOptions() {
    const axis = this.axes();
    return {
      ...axis,
      backgroundColor:"transparent",
      tooltip:{
        trigger:"item",confine:true,transitionDuration:0,formatter:params=>this.tooltip(params),
        backgroundColor:panelColor(),borderColor:isDark()?"#476886":"#c3d2df",borderWidth:1,
        textStyle:{color:ink(),fontSize:this.detailLabelSize()},extraCssText:"line-height:1.85; white-space:nowrap;"
      },
      visualMap:{show:false,dimension:3,seriesIndex:[0,1],min:0,max:100,inRange:{color:RiskScale.stops}},
      grid3D:{
        boxWidth:122,boxDepth:118,boxHeight:76,axisPointer:{show:false},
        environment:"none",
        viewControl:{projection:"orthographic",alpha:32,beta:-30,
          orthographicSize:this.el.clientWidth<760?195:169,minOrthographicSize:75,
          maxOrthographicSize:245,autoRotate:this.rotating,autoRotateSpeed:5,autoRotateAfterStill:1.2,panSensitivity:0},
        light:{main:{intensity:.36,alpha:45,beta:38,shadow:false},ambient:{intensity:.92}}
      }
    };
  }

  makeSeries(layer, animate) {
    const primary = [], sparse = [];
    const selection = this.compareCell;
    const highlighted = this.focused && layer.cells.find(cell => cell.x === selection.x && cell.y === selection.y && cell.n);
    for (const cell of layer.cells) {
      if (!cell.n) continue;
      const low = cell.n < 30;
      const target = highlighted === cell;
      const name = cell.x + ":" + cell.y;
      const opacity = target ? 1 : this.focused ? (low ? .13 : .22) : (low ? .25 : 1);
      const hoverOpacity = this.compareMode && !target ? Math.max(.6,opacity) : !this.focused && low ? .34 : opacity;
      const value = [cell.x,cell.y,cell.score,cell.prevalence,cell.n,cell.cases,
        Number((cell.score-cell.prevalence).toFixed(2))];
      (low?sparse:primary).push({
        id:name,name,value,itemStyle:{opacity},
        emphasis:{itemStyle:{color:RiskScale.color(cell.prevalence),opacity:hoverOpacity},label:{show:false}}
      });
    }
    const groups = [primary,sparse];
    const keys = groups.map(items=>items.map(item=>item.id).join(",")).join("|");
    const animateGeometry = animate && keys === this.geometryKey && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.geometryKey = keys;
    const motion = this.rimMotion = {
      from:this.rimScores,
      progress:groups.map(items => animateGeometry && items.length ? 0 : 1)
    };
    this.rimScores = new Map(groups.flat().map(({id,value}) => [id,value[2]]));
    const makeBars = (name,items,barSize,shading,index)=>({
      type:"bar3D",id:name,name,shading,barSize,bevelSize:.10,
      dimensions:["pulse","bmi","score","prevalence","n","cases","difference"],
      encode:{x:"pulse",y:"bmi",z:"score"},data:items,label:{show:false},
      animation:animateGeometry,animationDurationUpdate:230,
      animationEasingUpdate:t => (motion.progress[index] = 1 - (1 - t) ** 3)
    });
    const marker = highlighted ? [{
      value:[selection.x,selection.y,Math.min(100,highlighted.score+2)],
      label:{formatter:this.formatScore(highlighted.score)+" 分 · "+this.formatScore(highlighted.prevalence)+"%"}
    }] : [];
    return {
      animateGeometry,
      series:[
        makeBars("有效样本",primary,[8.3,7.0],"lambert",0),
        makeBars("低样本",sparse,[5.4,4.7],"color",1),
        {type:"scatter3D",id:"risk-marker",silent:true,animation:false,data:marker,symbolSize:11,
          itemStyle:{color:"#fff0a0",opacity:1,shadowBlur:8,shadowColor:"#f5c85b"},
          label:{show:true,position:"top",distance:6,fontSize:this.detailLabelSize(),fontWeight:"bold",
            color:"#f8e6ad",backgroundColor:"#14263d",padding:[5,7],borderRadius:4}}
      ]
    };
  }

  renderComparison() {
    const panel = $("risk-compare");
    panel.hidden = !this.compareMode;
    if (panel.hidden) return;
    const range = $("risk-compare-range"), scope = $("risk-compare-scope");
    const status = $("risk-compare-status"), results = $("risk-compare-levels");
    range.textContent = this.comparisonLabel() || "请选择脉压差 × BMI 区间";
    scope.textContent = this.comparisonScope();
    status.textContent = this.loading ? "正在同步分箱数据…" :
      !this.comparisonFresh ? "暂未取得最新分箱数据，请刷新。" :
      !this.compareCell ? "点击任意有样本的柱体，立即对照同一区间三档胆固醇；点击另一柱可更换。" : "";
    results.hidden = this.loading || !this.comparisonFresh || !this.focused || !this.data;
    if (results.hidden) {
      results.replaceChildren();
      return;
    }
    const {x,y} = this.compareCell;
    const cards = this.data.layers.map(layer=>{
      const cell = layer.cells.find(item=>item.x===x && item.y===y);
      const n = cell?.n || 0, active = layer.level===this.level;
      const card = document.createElement("div");
      card.className = "risk-compare-card";
      card.dataset.level = String(layer.level);
      card.classList.toggle("is-active",active);
      const title = document.createElement("strong");
      const count = document.createElement("span");
      const score = document.createElement("span");
      const prevalence = document.createElement("span");
      const label = document.createElement("small");
      title.textContent = layer.label + (active ? " · 当前档" : "");
      count.textContent = "样本量 " + n.toLocaleString() + " 人";
      score.textContent = "平均模型评分 " + (n ? this.formatScore(cell.score)+" 分" : "—");
      prevalence.textContent = "实测患病率 " + (n ? this.formatScore(cell.prevalence)+"%" : "—");
      label.textContent = !n ? "无样本" : n<30 ? "低样本（<30 人）" : " ";
      label.className = "risk-compare-badge";
      label.classList.toggle("is-sparse",n>0&&n<30);
      label.classList.toggle("is-empty",n===0);
      card.append(title,count,score,prevalence,label);
      return card;
    });
    results.replaceChildren(...cards);
    const activeCell = this.activeLayer?.cells.find(item=>item.x===x&&item.y===y);
    const notes = [];
    if (!activeCell?.n) notes.push("当前胆固醇档在所选格无样本，可切换档位查看。");
    if (this.comparisonContext.has("cardio")) notes.push("已按患病状态筛选，有样本的患病率固定为 " +
      (this.comparisonContext.get("cardio")==="1"?"100%":"0%") + "；取消患病状态筛选可比较患病率。");
    notes.push("低样本格仅供参考；三档为分组描述性对照，不代表因果。");
    status.textContent = notes.join(" ");
  }

  render(switching = false) {
    const layer = this.activeLayer;
    this.levelButtons.forEach(button=>button.setAttribute("aria-pressed",String(Number(button.dataset.riskLevel)===this.level)));
    this.syncComparisonControls();
    this.rotateButton.disabled = !layer?.total;
    this.empty.hidden = !!layer?.total;
    this.empty.textContent = layer ? "当前胆固醇档位没有可显示的样本" : "暂未取得风险分箱数据";
    this.renderComparison();
    if (!layer) {
      $("terrain-info").replaceChildren();
      if (this.initialized) {
        this.chart.clear();
        this.initialized = false;
        this.geometryKey = undefined;
      }
      return;
    }

    const {series,animateGeometry} = this.makeSeries(layer,switching);
    const dark = isDark();
    const options = !this.initialized ? {...this.baseOptions(),series} :
      this.dark!==dark ? {...this.axes(),tooltip:{backgroundColor:panelColor(),borderColor:dark?"#476886":"#83a8c0",textStyle:{color:ink()}},series} :
        {series};
    this.chart.setOption(options);
    this.initialized = true;
    this.dark = dark;
    if (switching && !animateGeometry && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.el.parentElement.animate([{opacity:.55},{opacity:1}],{duration:200});
    }
    const low = layer.cells.filter(cell=>cell.n>0&&cell.n<30).length;
    const empty = layer.cells.filter(cell=>!cell.n).length;
    const details = [
      "图示 "+layer.total.toLocaleString()+" 人",
      "低样本 "+low+" 格（不足 30 人）",
      "空格 "+empty+" 个",
      ...(layer.outside?["BMI 图示范围外 "+layer.outside.toLocaleString()+" 人"]:[])
    ];
    $("terrain-info").replaceChildren(...details.map(value => {
      const label = document.createElement("span");
      label.textContent = value;
      return label;
    }));
  }
}
