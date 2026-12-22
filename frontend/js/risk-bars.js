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
    this.focused = false;
    this.onSelect = onSelect;
    this.chart = echarts.init(this.el);
    this.chart.on("rendered", () => this.drawRims());
    this.setRotation(!matchMedia("(prefers-reduced-motion: reduce)").matches);
    this.levelButtons.forEach(button => {
      button.onclick = () => this.setLevel(Number(button.dataset.riskLevel));
    });
    this.anchorButton.onclick = () => {
      this.focused = !this.focused;
      if (this.focused && this.rotating) this.setRotation(false);
      this.render();
    };
    this.rotateButton.onclick = () => this.setRotation(!this.rotating);
    this.videoButton.onclick = () => this.exportVideo();
    this.chart.on("click", {seriesType:"bar3D"}, ({value}) => {
      if (!this.data || !value || !value[4]) return;
      const pp = this.data.pp_bins[value[0]], bmi = this.data.bmi_bins[value[1]];
      this.onSelect({pp,bmi,level:this.level});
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

  async exportVideo() {
    const layer = this.activeLayer;
    if (!layer?.total || this.recording) return;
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
      this.videoButton.disabled = !this.activeLayer?.total;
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

  update(data) {
    this.data = data;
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
    const anchor = this.data.anchor;
    const highlighted = this.focused && layer.cells.find(cell => cell.x === anchor.x && cell.y === anchor.y && cell.n);
    for (const cell of layer.cells) {
      if (!cell.n) continue;
      const low = cell.n < 30;
      const target = highlighted === cell;
      const name = cell.x + ":" + cell.y;
      const opacity = target ? 1 : this.focused ? (low ? .13 : .22) : (low ? .25 : 1);
      const hoverOpacity = !this.focused && low ? .34 : opacity;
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
      value:[anchor.x,anchor.y,Math.min(100,highlighted.score+2)],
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
    panel.hidden = !this.focused || !this.data;
    if (panel.hidden) return;
    const {anchor,layers} = this.data;
    const cards = layers.map(layer=>{
      const cell = layer.cells.find(item=>item.x===anchor.x && item.y===anchor.y);
      const card = document.createElement("div");
      card.className = "risk-compare-card";
      card.classList.toggle("is-active",layer.level===this.level);
      const title = document.createElement("strong");
      const score = document.createElement("span");
      const prevalence = document.createElement("span");
      title.textContent = layer.label + " · " + cell.n.toLocaleString() + " 人";
      score.textContent = "模型评分 " + this.formatScore(cell.score);
      prevalence.textContent = "样本患病率 " + (cell.n?this.formatScore(cell.prevalence)+"%":"—");
      card.append(title,score,prevalence);
      return card;
    });
    $("risk-compare-levels").replaceChildren(...cards);
  }

  render(switching = false) {
    const layer = this.activeLayer;
    this.levelButtons.forEach(button=>button.setAttribute("aria-pressed",String(Number(button.dataset.riskLevel)===this.level)));
    this.anchorButton.disabled = !layer;
    this.anchorButton.setAttribute("aria-pressed",String(this.focused));
    this.anchorButton.textContent = this.focused ? "取消定位" : "定位典型对照格";
    this.rotateButton.disabled = !layer?.total;
    this.videoButton.disabled = this.recording || !layer?.total;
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
