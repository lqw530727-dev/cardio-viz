# AI 心血管健康顾问（DeepSeek API）配置与接口说明

## 1. 你的 3 步极速配置（只需填 Key，绝不泄漏到 Git）

1. 在 `(cardio_viz)` 虚拟环境中安装轻量异步请求库 `httpx`：
   ```bash
   pip install httpx -i https://pypi.tuna.tsinghua.edu.cn/simple
   ```
2. 在 `backend/` 目录下，把 `llm_config.example.json` 复制一份并重命名为 **`llm_config.json`**，填入你的 DeepSeek 配置：
   ```json
   {
     "API_KEY": "sk-你的真实DeepSeek_API_KEY",
     "BASE_URL": "https://api.deepseek.com",
     "MODEL_NAME": "deepseek-chat",
     "TIMEOUT_SECONDS": 45
   }
   ```
   *(修改 `llm_config.json` 后实时生效，不需要重启后端；如果打包成 `.exe`，只需把 `llm_config.json` 放到 `CardioViz.exe` 同级目录即可。)*
3. **安全防泄漏**：立刻在项目根目录 `.gitignore` 末尾追加一行：
   ```gitignore
   llm_config.json
   ```
   *(如果以后重新运行 `build_exe.py` 打包 `.exe`，记得顺手在 `pyinstaller_cmd` 里加 `"--collect-all", "httpx"`。)*

## 2. 在 `backend/schemas.py` 末尾追加以下两段模型

```python
class ChatMessage(BaseModel):
    role: str = Field(..., pattern="^(user|assistant)$")
    content: str = Field(..., min_length=1)


class AdvisorRequest(BaseModel):
    patient: PatientBaseMetrics
    prediction: Dict[str, Any]
    simulation: Optional[Dict[str, Any]] = None
    counterfactuals: Optional[List[Dict[str, Any]]] = None
    history: List[ChatMessage] = Field(default_factory=list)
    question: Optional[str] = None
```

## 3. 在 `backend/main.py` 中新增 AI 健康顾问接口

1. 在 `main.py` 顶部导入区补充：
   ```python
   from llm_service import get_health_advice, is_llm_configured, load_llm_config, stream_health_advice
   from schemas import AdvisorRequest
   ```
2. 在 `main.py` 挂载 `StaticFiles` **之前**追加这 3 个接口：
   ```python
   @app.get("/api/ai/status", tags=["AI 健康顾问"])
   def ai_advisor_status():
       cfg = load_llm_config()
       return {"configured": is_llm_configured(cfg), "model": cfg.get("MODEL_NAME", "")}


   @app.post("/api/ai/advisor", tags=["AI 健康顾问"])
   async def ai_advisor_once(payload: AdvisorRequest):
       """一次性返回完整 JSON 回复（适合简单对接）。"""
       return await get_health_advice(
           patient=payload.patient.model_dump(),
           prediction=payload.prediction,
           simulation=payload.simulation,
           counterfactuals=payload.counterfactuals,
           history=[m.model_dump() for m in payload.history],
           question=payload.question,
       )


   @app.post("/api/ai/advisor/stream", tags=["AI 健康顾问"])
   async def ai_advisor_stream(payload: AdvisorRequest):
       """SSE 流式打字机输出接口（答辩展示效果更佳，断网自动兜底）。"""
       gen = stream_health_advice(
           patient=payload.patient.model_dump(),
           prediction=payload.prediction,
           simulation=payload.simulation,
           counterfactuals=payload.counterfactuals,
           history=[m.model_dump() for m in payload.history],
           question=payload.question,
       )
       return StreamingResponse(gen, media_type="text/event-stream")
   ```

## 4. 前端调用流式打字机示例（可直接给队友移植到 `predict.html`）

```js
async function askAiAdvisorStream(payload, onChunk) {
  const res = await fetch(`${API_BASE}/api/ai/advisor/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n\n");
    buffer = lines.pop();
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const msg = JSON.parse(line.slice(5).trim());
      if (msg.delta) onChunk(msg.delta);
    }
  }
}
```
