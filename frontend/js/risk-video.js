async function recordRiskVideo(source, layerLabel) {
  const width = 1120, plotHeight = 716, plotTop = 94;
  const video = document.createElement("canvas");
  video.width = width;
  video.height = 862;
  if (!video.captureStream || !window.MediaRecorder) {
    throw Error("当前浏览器不支持旋转视频导出。");
  }

  const dark = isDark(), focused = source.focused;
  const comparison = focused ? source.comparisonLabel() : "";
  const option = source.chart.getOption();
  const startAngle = -30;
  Object.assign(option.grid3D[0].viewControl, {
    alpha:32,beta:startAngle,center:[0,0,0],orthographicSize:184,autoRotate:false,animation:false
  });
  option.grid3D[0].temporalSuperSampling = {enable:false};
  option.tooltip[0].show = false;
  option.animation = false;
  option.series.forEach(series => { series.animation = false; });
  for (const axis of [option.xAxis3D,option.yAxis3D,option.zAxis3D]) {
    axis[0].axisLabel.fontSize = 21;
  }
  option.zAxis3D[0].axisLabel.margin = dark ? 17 : 34;
  option.series.find(series=>series.id==="risk-marker").label.fontSize = 18;

  const background = await riskVideoBackground(width, video.height, plotTop, plotHeight, layerLabel, dark, comparison);
  const stage = document.createElement("div");
  const chart = echarts.init(stage,null,{width,height:plotHeight,devicePixelRatio:1});
  const rims = document.createElement("canvas");
  const context = video.getContext("2d");
  const motion = {progress:[1,1]};
  try {
    chart.setOption(option);
    const grid = chart.getModel().getComponent("grid3D");
    // Drive the same orbit controller as the live chart in a separate WebGL view.
    const orbit = chart.getViewOfComponentModel(grid)._control;
    const paint = angle => {
      orbit.setBeta(angle);
      orbit.update();
      chart.getZr().flush();
      const plot = chart.renderToCanvas({pixelRatio:1,backgroundColor:"transparent"});
      source.drawRims(chart,rims,motion,focused,dark);
      context.drawImage(background,0,0);
      context.drawImage(plot,0,plotTop);
      context.drawImage(rims,0,plotTop);
    };
    paint(startAngle);
    return await captureRiskTurn(video,progress=>paint(startAngle+360*progress));
  } finally {
    chart.dispose();
  }
}

async function riskVideoBackground(width,height,plotTop,plotHeight,layerLabel,dark,comparison) {
  const background = document.createElement("canvas");
  background.width = width;
  background.height = height;
  const context = background.getContext("2d");
  context.fillStyle = dark ? "#101d31" : "#edf5fb";
  context.fillRect(0,0,width,height);
  const shell = document.querySelector("#chart-terrain .terrain-optical-frame");
  const optical = new Image();
  optical.src = "data:image/svg+xml," + encodeURIComponent(new XMLSerializer().serializeToString(shell));
  const scenery = new Image();
  scenery.src = new URL(dark?"css/images/cardioviz-risk-stage.svg?v=3":"css/images/cardioviz-risk-stage-light.svg?v=1",document.baseURI).href;
  await scenery.decode().then(() => {
    context.globalAlpha = dark ? .88 : .78;
    context.drawImage(scenery,0,plotTop,width,plotHeight);
  }).catch(() => {});
  await optical.decode().then(() => {
    context.globalAlpha = dark ? .88 : .62;
    context.drawImage(optical,0,plotTop,width,plotHeight);
  }).catch(() => {});
  context.globalAlpha = 1;
  context.fillStyle = dark ? "#eef6ff" : "#17304a";
  context.font = '700 32px "Microsoft YaHei", sans-serif';
  context.fillText("脉压差 × BMI 风险分布",38,46);
  context.font = '500 18px "Microsoft YaHei", sans-serif';
  context.fillText("X 脉压差 (mmHg)　 Y BMI　 Z 平均模型评分",38,80);
  context.textAlign = "right";
  context.fillText("胆固醇：" + layerLabel,width-38,46);
  if(comparison){
    context.font = '500 15px "Microsoft YaHei", sans-serif';
    context.fillText("对照格 · " + comparison,width-38,80);
    context.font = '500 18px "Microsoft YaHei", sans-serif';
  }

  const left = width/2-125, right = left+278;
  const gradient = context.createLinearGradient(left,0,right,0);
  RiskScale.stops.forEach((color,index) => gradient.addColorStop(index/(RiskScale.stops.length-1),color));
  context.fillStyle = gradient;
  context.fillRect(left,height-40,right-left,8);
  context.fillStyle = dark ? "#d4e4f2" : "#17304a";
  context.fillText("柱色　样本患病率　0%",left-12,height-29);
  context.textAlign = "left";
  context.fillText("100%",right+12,height-29);
  return background;
}

async function captureRiskTurn(canvas, paint) {
  const fps = 24, duration = 6500;
  const formats = ["video/mp4;codecs=avc1","video/webm;codecs=vp8","video/webm"];
  const stream = canvas.captureStream(fps);
  let recorder, frame, timer;
  try {
    for (const mimeType of formats.filter(type=>MediaRecorder.isTypeSupported(type))) {
      try {
        const candidate = new MediaRecorder(stream,{mimeType,videoBitsPerSecond:5_000_000});
        candidate.start();
        recorder = candidate;
        break;
      } catch {
        // Try the next encoder if this browser cannot initialize the preferred one.
      }
    }
    if (!recorder) throw Error("当前浏览器无法录制 MP4 或 WebM。");

    return await new Promise((resolve,reject) => {
      const chunks = [];
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.onerror = () => reject(Error("视频录制失败，请重试。"));
      recorder.onstop = () => {
        if (chunks.length) resolve(new Blob(chunks,{type:recorder.mimeType}));
        else reject(Error("未生成视频帧，请重试。"));
      };
      timer = setTimeout(()=>reject(Error("录制超时，请保持大屏打开后重试。")),16000);
      const start = performance.now();
      let next = 0;
      const step = now => {
        const elapsed = now-start;
        try {
          if (elapsed>=next || elapsed>=duration) {
            paint(Math.max(0,Math.min(1,elapsed/duration)));
            next = elapsed+1000/fps-5;
          }
          // Give the capture stream time to collect the final frame.
          if (elapsed>=duration+1000/fps) recorder.stop();
          else frame = requestAnimationFrame(step);
        } catch (error) {
          reject(error);
        }
      };
      frame = requestAnimationFrame(step);
    });
  } finally {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    if (recorder && recorder.state!=="inactive") recorder.stop();
    stream.getTracks().forEach(track=>track.stop());
  }
}
