# ConceptTree 后端架构拆解（Human-in-Code Wiki）

> 主业务链路：`POST /api/deep-learn/sessions/{session_id}/message`（深学提交作答 → 判题 → 更新五维状态 → 连错 2 次自动重讲 → SSE 返回）。
> 由 `wiki-sync sync` 生成，与当前源码哈希绑定。


## L1 · 全局后端架构

按调用方、应用内部、存储与外部服务分区

### 第 1 步 · 发起请求 — 浏览器 SPA

- **收到什么**：用户点击或作答；后端返回的 JSON / SSE 帧。
- **做什么**：统一经 services/api.js 发请求；流式接口按行解析 data: {...} 更新界面。
- **交给谁**：FastAPI 应用入口 main.py。
- **代码位置**：`—`
- **术语白话**：SSE：服务器单向持续推送文本帧，前端边收边渲染，不用等全部生成完。
- **数据变化**：`发出 Authorization: Bearer <JWT>`；`接收 chunk / state_change / done`

### 第 2 步 · 入口与分发 — main.py · 应用装配

- **收到什么**：所有 /api/* HTTP 请求。
- **做什么**：生成 request_id、写入安全响应头；把数据库/校验异常统一转为 {success:false, error:{code,message}}。
- **交给谁**：按 URL 前缀分发给 routers/ 下 9 个路由文件。
- **代码位置**：`ConceptTree/backend/main.py:107`
- **术语白话**：中间件：所有请求进出都要经过的公共层，集中处理限流、请求 ID 和安全头。
- **数据变化**：`request.state.request_id = uuid`；`X-Frame-Options: DENY`

```python
async def request_observability_and_security_headers(
    request: Request, call_next
):
    request_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex
    request.state.request_id = request_id
    started = time.perf_counter()
    response = await call_next(request)
    duration_ms = (time.perf_counter() - started) * 1000
    route = getattr(request.scope.get("route"), "path", request.url.path)
    record_request(
        method=request.method,
        route=route,
        status_code=response.status_code,
        duration_ms=duration_ms,
    )
    logger.info(
        json.dumps(
            {
                "event": "http_request",
                "requestId": request_id,
                "method": request.method,
                "path": request.url.path,
                # ▶ 优先复用前端传入的 X-Request-ID，否则生成 uuid，挂在 request.state 上供路由和追踪读取。
                "route": route,
                "statusCode": response.status_code,
                # ▶ call_next(request) 把请求交给后续中间件与命中的 APIRouter。
                "durationMs": round(duration_ms, 2),
                # ▶ 计算整个请求在应用内的耗时（毫秒）。
            },
            ensure_ascii=False,
            # ▶ record_request 记录方法、路由模板、状态码与耗时，供管理后台系统健康页统计。
        )
    )
    response.headers.setdefault("X-Request-ID", request_id)
    # ▶ 把同一个 request_id 写进响应头 X-Request-ID，前端报错时可凭它直接检索后端日志。
```

### 第 3 步 · 深学协调 — 深入学习子系统

- **收到什么**：深学会话创建、初始化讲课、学生作答、控制指令、生成插图。
- **做什么**：DeepLearnService 协调状态机与三条 Flow，逐概念讲课、判题并更新学习者五维状态。
- **交给谁**：点击进入深学子系统（主业务） ›
- **代码位置**：`ConceptTree/backend/routers/deep_learn.py:291`
- **术语白话**：协调者（Mediator）：各子流程通过 DeepLearnService 共享 Agent 与落库能力，不互相调用。
- **数据变化**：`R deep_learn_sessions, nodes`；`W deep_learn_sessions, user_learning_profile`；`W session_trace_events`

```python
@router.post("/sessions/{session_id}/message")
async def send_message(
    session_id: str,
    req: MessageRequest,
    http_request: Request,
    background_tasks: BackgroundTasks,
    user_id: str = Depends(get_current_user_id),
    # ▶ Depends 在进函数前先校验 JWT 并解析出 user_id；未带有效 Token 直接返回 401。
):
    session = _load_owned_session(session_id, user_id)
    # ▶ 按 session_id + user_id 查 deep_learn_sessions，查不到返回 404，防止越权访问他人会话。
    node_meta = await _load_localized_meta(session, req.language)
    # ▶ 读取 nodes 的 name/why/what；若界面为英文则调 NodeLocalizer 翻译概念列表，中文直接用原值。
    stream = get_deep_learn_service().stream_message(
    # ▶ 获取惰性单例 DeepLearnService，创建 stream_message 异步生成器（调用时暂未执行，迭代时才运行）。
        session,
        node_meta,
        req.content,
        background_tasks=background_tasks,
        # ▶ 透传 FastAPI BackgroundTasks，供测试通过后的情景/程序记忆后台聚合使用。
        language=req.language,
    )
    return StreamingResponse(
    # ▶ StreamingResponse 以 text/event-stream 持续把生成器 yield 的字符串推给浏览器。
        _traced_sse_stream(
        # ▶ _traced_sse_stream 包裹原始流：每帧检查客户端是否断连，结束时把耗时与状态写入 session_trace_events。
            session=session,
            user_id=user_id,
            http_request=http_request,
            event_name="message",
            attributes={
                "language": req.language,
                "contentLength": len(req.content),
            },
            stream=stream,
        ),
        media_type=SSE_MEDIA_TYPE,
        headers=SSE_HEADERS,
    )
```

### 第 4 步 · 读写数据库 — PostgreSQL

- **收到什么**：DbSession.execute(sql, params)。
- **做什么**：从连接池借出连接，自动把 ? 占位符安全转成 %s，请求结束归还连接。
- **交给谁**：Supabase PostgreSQL。
- **代码位置**：`ConceptTree/backend/database.py:229`
- **术语白话**：连接池：保存可复用的数据库连接，省得每次请求都重新建连。
- **数据变化**：`get_db：随请求借还`；`get_db_context：独立事务块`

```python
def get_db() -> Generator[DbSession, None, None]:
    session = DbSession(_acquire_connection(), _release_connection)
    # ▶ 从 _ConnectionPoolRegistry 管理的连接池借出一个连接，包成 DbSession。
    try:
        yield session
    finally:
        session.close()
        # ▶ 请求结束（或抛异常）时 close() 将连接归还连接池，而不是真正断开 TCP。


@contextmanager
def get_db_context() -> Generator[DbSession, None, None]:
    session = DbSession(_acquire_connection(), _release_connection)
    # ▶ get_db_context 与 get_db 使用同一个池，服务层可脱离请求生命周期独立开事务。
    try:
        yield session
    finally:
        session.close()
```

### 第 5 步 · 调用大模型 — LLM API

- **收到什么**：system_prompt + user_prompt（JSON 模式或流式）。
- **做什么**：UnifiedLLMClient 负责超时、重试、错误分类、JSON 解析与调用链追踪。
- **交给谁**：返回结构化 JSON 或 token 流。
- **代码位置**：`ConceptTree/backend/services/llm/client.py:429`
- **术语白话**：惰性初始化：第一次调模型时才创建 SDK 客户端，启动与单测无需 API Key。
- **数据变化**：`chat_json → Dict`；`chat_stream → AsyncGenerator[str]`

```python
    async def chat_json(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        temperature: Optional[float] = None,
        max_tokens: int = _DEFAULT_CHAT_MAX_TOKENS,
        model: Optional[str] = None,
        max_retries: Optional[int] = None,
    ) -> Dict[str, Any]:
        """Send a JSON-mode chat request and parse the JSON object response."""
        messages = [
            LLMMessage(role="system", content=system_prompt),
            LLMMessage(role="user", content=user_prompt),
        ]
        response = await self.chat(
        # ▶ 底层调用 self.chat，进入统一的 Provider 选择、超时与重试逻辑。
            messages=messages,
            temperature=temperature,
            response_format=_JSON_OBJECT_FORMAT,
            # ▶ 传入 response_format={'type': 'json_object'}，要求兼容模型只输出合法 JSON。
            max_tokens=max_tokens,
            model=model,
            max_retries=max_retries,
        )
        try:
            return json.loads(response.content, strict=False)
            # ▶ json.loads(..., strict=False) 兼容模型输出中的换行符，返回 Python dict。
        except json.JSONDecodeError as error:
        # ▶ 若模型仍输出了非 JSON 文本，包装成 LLMServiceError 交给上层 Agent 兜底。
            raise LLMServiceError(
                f"Failed to parse JSON response: {error}"
            ) from error
```

### 第 6 步 · SSE 返回 — 深入学习子系统

- **收到什么**：深学会话创建、初始化讲课、学生作答、控制指令、生成插图。
- **做什么**：DeepLearnService 协调状态机与三条 Flow，逐概念讲课、判题并更新学习者五维状态。
- **交给谁**：点击进入深学子系统（主业务） ›
- **代码位置**：`ConceptTree/backend/routers/deep_learn.py:291`
- **术语白话**：协调者（Mediator）：各子流程通过 DeepLearnService 共享 Agent 与落库能力，不互相调用。
- **数据变化**：`R deep_learn_sessions, nodes`；`W deep_learn_sessions, user_learning_profile`；`W session_trace_events`

```python
@router.post("/sessions/{session_id}/message")
async def send_message(
    session_id: str,
    req: MessageRequest,
    http_request: Request,
    background_tasks: BackgroundTasks,
    user_id: str = Depends(get_current_user_id),
    # ▶ Depends 在进函数前先校验 JWT 并解析出 user_id；未带有效 Token 直接返回 401。
):
    session = _load_owned_session(session_id, user_id)
    # ▶ 按 session_id + user_id 查 deep_learn_sessions，查不到返回 404，防止越权访问他人会话。
    node_meta = await _load_localized_meta(session, req.language)
    # ▶ 读取 nodes 的 name/why/what；若界面为英文则调 NodeLocalizer 翻译概念列表，中文直接用原值。
    stream = get_deep_learn_service().stream_message(
    # ▶ 获取惰性单例 DeepLearnService，创建 stream_message 异步生成器（调用时暂未执行，迭代时才运行）。
        session,
        node_meta,
        req.content,
        background_tasks=background_tasks,
        # ▶ 透传 FastAPI BackgroundTasks，供测试通过后的情景/程序记忆后台聚合使用。
        language=req.language,
    )
    return StreamingResponse(
    # ▶ StreamingResponse 以 text/event-stream 持续把生成器 yield 的字符串推给浏览器。
        _traced_sse_stream(
        # ▶ _traced_sse_stream 包裹原始流：每帧检查客户端是否断连，结束时把耗时与状态写入 session_trace_events。
            session=session,
            user_id=user_id,
            http_request=http_request,
            event_name="message",
            attributes={
                "language": req.language,
                "contentLength": len(req.content),
            },
            stream=stream,
        ),
        media_type=SSE_MEDIA_TYPE,
        headers=SSE_HEADERS,
    )
```

#### 连线数据契约

| 连线 | 传递内容与代码位置 |
| --- | --- |
| HTTP /api/* | 浏览器 → main.py<br>Header: Authorization Bearer <JWT><br>Body: JSON {content, language}<br>main.py:151 include_router |
| e2 | main.py → auth/user/plans/notes/stats<br>按 /api/auth、/api/plans 等前缀匹配 APIRouter |
| e3 | main.py → routers/graph.py<br>挂载 /plans/{plan_id}/graph 与节点子路径 |
| e4 | main.py → routers/ai.py<br>挂载 /api/ai/*，支持 SSE StreamingResponse |
| e5 | 主业务链路：深学作答<br>POST /api/deep-learn/sessions/{id}/message<br>再次点击连线进入深学子系统 › |
| SQL R/W | DeepLearnService ↔ PostgreSQL<br>R: deep_learn_sessions, nodes<br>W: recent_turns, state, concepts_status, weak_points, difficulty_level |
| LLM | Agents → UnifiedLLMClient → LLM API<br>chat_json（判题/翻译）与 chat_stream（讲课）<br>每次调用记录 session_trace_events |
| 图谱 / 对话 | AIService → UnifiedLLMClient<br>读取 services/llm/configs/*.json 组装 Prompt |
| SSE 流式返回 | 后端 → 浏览器<br>StreamingResponse 逐帧推送 data: {...}<br>state_change → assessment → chunk* → questions → done |


## L2 · 深入学习子系统

接口层 → 协调者与纯函数状态机 → 三条执行流与记忆

### 第 1 步 · 接收作答 — /message ★

- **收到什么**：session_id + {content, language}
- **做什么**：读会话、验归属、准备多语言节点元数据。
- **交给谁**：点击进入作答判题流程 ›
- **代码位置**：`routers/deep_learn.py:291`
- **术语白话**：主链路：串起状态机、判题、掌握度更新与重讲。
- **数据变化**：`触发 7 步作答判题流`

```python
@router.post("/sessions/{session_id}/message")
async def send_message(
    session_id: str,
    req: MessageRequest,
    http_request: Request,
    background_tasks: BackgroundTasks,
    user_id: str = Depends(get_current_user_id),
    # ▶ Depends 在进函数前先校验 JWT 并解析出 user_id；未带有效 Token 直接返回 401。
):
    session = _load_owned_session(session_id, user_id)
    # ▶ 按 session_id + user_id 查 deep_learn_sessions，查不到返回 404，防止越权访问他人会话。
    node_meta = await _load_localized_meta(session, req.language)
    # ▶ 读取 nodes 的 name/why/what；若界面为英文则调 NodeLocalizer 翻译概念列表，中文直接用原值。
    stream = get_deep_learn_service().stream_message(
    # ▶ 获取惰性单例 DeepLearnService，创建 stream_message 异步生成器（调用时暂未执行，迭代时才运行）。
        session,
        node_meta,
        req.content,
        background_tasks=background_tasks,
        # ▶ 透传 FastAPI BackgroundTasks，供测试通过后的情景/程序记忆后台聚合使用。
        language=req.language,
    )
    return StreamingResponse(
    # ▶ StreamingResponse 以 text/event-stream 持续把生成器 yield 的字符串推给浏览器。
        _traced_sse_stream(
        # ▶ _traced_sse_stream 包裹原始流：每帧检查客户端是否断连，结束时把耗时与状态写入 session_trace_events。
            session=session,
            user_id=user_id,
            http_request=http_request,
            event_name="message",
            attributes={
                "language": req.language,
                "contentLength": len(req.content),
            },
            stream=stream,
        ),
        media_type=SSE_MEDIA_TYPE,
        headers=SSE_HEADERS,
    )
```

### 第 2 步 · 读会话节点 — _load_owned_session + 本地化节点

- **收到什么**：session_id + user_id
- **做什么**：SQL 按 id+user_id 查会话，不存在返回 404；读取节点 name/why/what。
- **交给谁**：SessionState + node_meta
- **代码位置**：`routers/deep_learn.py:128`
- **术语白话**：归属校验：SQL 层直接限定 user_id，防止越权读别人会话。
- **数据变化**：`R deep_learn_sessions · R nodes`

```python
def _load_owned_session(session_id: str, user_id: str) -> SessionState:
# ▶ 接收路径里的 session_id 与 JWT 解析出的 user_id。
    with get_db_context() as db:
        _schema_guard.ensure(db)
        session = get_session_by_id(db, session_id=session_id, user_id=user_id)
        # ▶ 执行 SELECT * FROM deep_learn_sessions WHERE id=? AND user_id=?，非本人会话同样返回空。
    if not session:
    # ▶ 未查到记录时抛出 404 NOT_FOUND，不暴露会话是否属于别人。
        raise HTTPException(
            status_code=404,
            detail={"code": NOT_FOUND, "message": "会话不存在"},
        )
    return session


async def _load_localized_meta(session: SessionState, language: str) -> dict:
# ▶ 根据会话语言准备节点名称、学习原因和 what_list 概念列表。
    with get_db_context() as db:
    # ▶ 另起一个短连接读取 nodes 表的 name, why, what 三列。
        node_meta = fetch_node_meta(db, session.node_id)
    service = get_deep_learn_service()
    return await service.localize_node_meta(node_meta, language)
    # ▶ 交给 NodeLocalizer：zh-CN 直接返回原文，en-US 调 LLM 翻译并做进程内缓存。
```

### 第 3 步 · 协调者派活 — DeepLearnService

- **收到什么**：SessionState, node_meta, content / command
- **做什么**：问状态机拿 Decision → 持久化对话 → 派发给对应 Flow → finally 发 done。
- **交给谁**：TeachingFlow / AssessmentFlow / TestFlow
- **代码位置**：`services/deep_learn/service.py:330`
- **术语白话**：Mediator：Flow 之间不互相 import，都经 service 协作。
- **数据变化**：`_persist_session：先写库再同步内存`

```python
    async def stream_message(
        self,
        session: SessionState,
        node_meta: dict,
        content: str,
        background_tasks: Optional[BackgroundTasks] = None,
        language: str = ZH_CN,
    ) -> AsyncGenerator[str, None]:
        try:
            decision = decide_on_user_message(session.state)
            if decision.action == "assess_per_question":
                new_turns = (
                    session.recent_turns
                    + [{"role": "user", "content": content}]
                )[-RECENT_TURNS_WINDOW:]
                _persist_session(session, recent_turns=new_turns)
                async for event in self._run_assessment(
                # ▶ 把上下文与学生回答交给 AssessmentFlow.run，逐事件向外 yield。
                    session,
                    node_meta,
                    content,
                    is_test=session.state == TESTING,
                    # ▶ 通过 session.state == TESTING 区分是单概念问答还是综合测试作答。
                    background_tasks=background_tasks,
                    language=language,
                ):
                    yield event
            else:
                yield _error_sse(
                # ▶ 状态非法（如正在讲课中）时返回 INVALID_STATE 错误帧，且不会写入对话记录。
                    "INVALID_STATE",
                    f"cannot handle message in state {session.state}",
                    # ▶ 纯函数 decide_on_user_message(session.state) 只根据当前状态算出 Decision，不碰数据库。
                )
                # ▶ 只有 QUESTIONING（或 TESTING）状态才返回 assess_per_question；其余状态走 else 拒绝。
        except Exception as error:
        # ▶ 把用户回答追加到 recent_turns 末尾，再用 [-8:] 截断，保持最多 8 条对话窗口。
            logger.exception("stream_message error")
            yield _error_sse(INTERNAL_ERROR, error)
        finally:
        # ▶ 无论成功、业务拒绝还是异常，finally 都保证最后发送一帧 done，让前端结束 loading。
            yield _sse("done")
            # ▶ _persist_session 先执行 UPDATE deep_learn_sessions 提交，再把 new_turns 同步到内存 session 对象。
```

```python
def _persist_session(session: SessionState, **fields: Any) -> None:
    """Write session fields atomically to DB, then mirror onto memory."""
    with get_db_context() as db:
        update_session(db, session.id, **fields)
    for key, value in fields.items():
    # ▶ 通过 get_db_context 从连接池借出一个连接。；数据库已提交，将相同字段逐个 setattr 到当前请求的内存 session 上，供后续 Flow 直接读取。
        setattr(session, key, value)
        # ▶ update_session 按字段白名单拼 UPDATE 并 commit；若抛错，下面的内存修改不会执行。
```

### 第 4 步 · 状态机决策 — state_machine.py 纯函数 → Decision

- **收到什么**：(state, command / wrong_count)
- **做什么**：根据当前状态与动作计算 next_state、action、teach_mode。
- **交给谁**：返回冻结的 Decision 数据类
- **代码位置**：`services/deep_learn/state_machine.py:86`
- **术语白话**：纯函数状态机：不碰 IO，相同输入永远得到相同输出。
- **数据变化**：`QUESTIONING → EVALUATING`；`wrong≥2 → teach(probe_stuck)`

```python
def decide_on_user_message(state: DeepLearnState) -> Decision:
    if state == QUESTIONING:
    # ▶ 单概念讲完课等待回答时，状态为 QUESTIONING。
        return Decision(next_state=EVALUATING, action="assess_per_question")
        # ▶ 收到回答后进入 EVALUATING，动作设为 assess_per_question。
    if state == TESTING:
    # ▶ 若当前处于综合测试 TESTING，则进入 EVALUATING_TEST，但同样走判题动作。
        return Decision(
            next_state=EVALUATING_TEST, action="assess_per_question"
        )
    logger.warning(
        "decide_on_user_message called in unexpected state: %s", state
    )
    return Decision(next_state=state, action=_WAIT_USER)
    # ▶ 其他状态不允许发普通消息，返回 wait_user，由上层转为 INVALID_STATE。


def decide_on_assessment_done(
    state: DeepLearnState,
    *,
    is_correct: bool,
    new_wrong_count: int,
    test_current_index: int = 0,
    test_total: int = DEFAULT_TEST_TOTAL,
) -> Decision:
    if state == EVALUATING:
    # ▶ 判题完成后，区分单概念评估（EVALUATING）与综合测试评估。
        if not is_correct and new_wrong_count >= PROBE_STUCK_WRONG_COUNT:
        # ▶ 答错且累计错误次数达到阈值 PROBE_STUCK_WRONG_COUNT(2) 时，触发自动重讲。
            return Decision(
                next_state=TEACHING,
                action="teach",
                teach_mode="probe_stuck",
                # ▶ teach_mode 设为 probe_stuck，TeachingFlow 会据此让模型换角度针对性讲解卡点。
            )
        return Decision(next_state=AWAITING_COMMAND, action="show_commands")
        # ▶ 答对或仅错 1 次时进入 AWAITING_COMMAND，由学生选择继续、展开、重讲或跳过。

    if state == EVALUATING_TEST:
        if test_current_index < test_total - 1:
            return Decision(next_state=TESTING, action="emit_next_test_q")
        return Decision(next_state=TESTING, action="final_judge")

    logger.warning(
        "decide_on_assessment_done called in unexpected state: %s", state
    )
    return Decision(next_state=state, action=_WAIT_USER)
```

### 第 5 步 · 单题判题 — AssessmentFlow

- **收到什么**：_LessonContext + user_answer
- **做什么**：切 EVALUATING → 用稳定 operation 调判题 Agent → 合并弱点/难度/连错数 → 分支指令或重讲。
- **交给谁**：点击进入 L3 作答流程 ›
- **代码位置**：`services/deep_learn/assessment_flow.py:152`
- **术语白话**：五维状态：state、concepts_status、wrong_count、weak_points、difficulty。
- **数据变化**：`触发 MemoryUpdateService.fire`

```python
    async def run(
        self, ctx: _LessonContext, user_answer: str, *, is_test: bool
    ) -> AsyncGenerator[str, None]:
        session = ctx.session
        yield self._enter_state(
        # ▶ 先把状态从 QUESTIONING 切到 EVALUATING（写库并推送 state_change 帧）。
            session, EVALUATING_TEST if is_test else EVALUATING
        )
        current_concept = ctx.current_concept()
        # ▶ 取出当前正在学习的概念名称作为本题考查点。
        q_idx = session.test_current_index
        has_test_question = is_test and q_idx < len(session.test_questions)
        question = (
            session.test_questions[q_idx]
            if has_test_question
            else current_concept
        )

        try:
            result = await self._service.assessment_per_q.run(
            # ▶ 调用 AssessmentPerQuestionAgent，传入概念、学生回答、历史连错数与已知弱点。
                concept=current_concept,
                question=question,
                user_answer=user_answer,
                prev_wrong_count=session.wrong_count_current,
                weak_points=session.weak_points,
                language=ctx.language,
                operation_id=(
                    f"{session.id}:test-assessment:{q_idx}:"
                    f"{session.wrong_count_current}"
                    if is_test
                    else f"{session.id}:assessment:{session.current_concept_index}:"
                    f"{session.wrong_count_current}"
                ),
            )
            # ▶ 按会话、题目位置和连错数生成 operation 前缀，供 nextloop 恢复与结果去重。
        except _AGENT_ERRORS as error:
            logger.error("AssessmentPerQuestionAgent raised: %s", error)
            yield _error_sse(AI_ERROR, error)
            return

        yield _sse(
        # ▶ 第一时间把判题结果（对错、讲解、反馈）作为 assessment 帧推给前端。
            "assessment",
            is_correct=result.is_correct,
            explanation=result.explanation,
            feedback=result.feedback,
        )
        update = _AssessmentUpdate.from_result(session, result)
        # ▶ _AssessmentUpdate.from_result 计算合并去重后的弱点列表与钳制后的难度等级。
        if is_test:
            step = self._test_flow.advance_test(
                ctx,
                result=result,
                question=question,
                user_answer=user_answer,
                update=update,
            )
        else:
            session.wrong_count_current = result.wrong_count
            # ▶ 同步更新内存中的 wrong_count_current，供下一步分支判断使用。
            step = self._advance_concept_step(ctx, result=result, update=update)
            # ▶ 进入 _advance_concept_step，处理答对推进或答错分支。
        async for event in step:
            yield event
```

```python
    async def _advance_concept_step(
        self,
        ctx: _LessonContext,
        *,
        result: AssessmentPerQuestionOutput,
        update: _AssessmentUpdate,
    ) -> AsyncGenerator[str, None]:
        if result.is_correct:
        # ▶ is_correct=True 时走 _handle_correct_concept：标记 done，若全部概念完成则进入就绪评估。
            async for event in self._handle_correct_concept(ctx, update):
                yield event
            return

        session = ctx.session
        idx = session.current_concept_index
        decision = decide_on_assessment_done(
        # ▶ 答错时询问状态机：根据 result.wrong_count 决定是重讲还是给指令。
            EVALUATING,
            is_correct=False,
            new_wrong_count=result.wrong_count,
        )
        if decision.teach_mode == "probe_stuck":
        # ▶ 若决策为 probe_stuck（连错 2 次），触发长期记忆事件。
            self._fire_concept_memory(ctx, "concept_failed_twice")
            # ▶ 向 MemoryUpdateService 发送 concept_failed_twice，将该概念写入长期薄弱列表。
        next_state = None if decision.action == "teach" else AWAITING_COMMAND
        _apply_concept_outcome(
        # ▶ _apply_concept_outcome 将概念状态、连错数、弱点、难度打包成一次 UPDATE 写库。
            session,
            _ConceptOutcome(
                idx=idx,
                status=CONCEPT_FAILED,
                # ▶ 当前概念状态设为 CONCEPT_FAILED（前端概念列表对应项变红）。
                wrong_count=result.wrong_count,
                update=update,
                next_state=next_state,
            ),
            self._persist,
        )
        yield _sse("concept_update", index=idx, status=CONCEPT_FAILED)
        # ▶ 向前端推送 concept_update 帧，实时更新概念进度 UI。
        if decision.action == "teach":
        # ▶ decision.action == 'teach' 时，立即进入自动重讲分支。
            async for event in self._teach(
            # ▶ 通过协调者持有的 _teach 调用 TeachingFlow，以 probe_stuck 模式流式重讲。
                session,
                ctx.node_meta,
                mode="probe_stuck",
                background_tasks=ctx.background_tasks,
                language=ctx.language,
            ):
                yield event
        else:
            async for event in _emit_concept_commands():
            # ▶ 未达到重讲阈值时，只推送 continue / expand / skip / reteach 四个指令按钮。
                yield event
```

### 第 6 步 · 写会话记忆 — deep_learn_sessions

- **收到什么**：update_session(db, id, **fields)
- **做什么**：白名单过滤允许更新的 13 个字段，执行 UPDATE 并 commit。
- **交给谁**：PostgreSQL
- **代码位置**：`services/deep_learn/session_repo.py:91`
- **术语白话**：字段白名单：防止把任意键拼进 UPDATE 语句。
- **数据变化**：`updated_at = NOW()`

```python
def _persist_session(session: SessionState, **fields: Any) -> None:
    """Write session fields atomically to DB, then mirror onto memory."""
    with get_db_context() as db:
        update_session(db, session.id, **fields)
    for key, value in fields.items():
    # ▶ 通过 get_db_context 从连接池借出一个连接。；数据库已提交，将相同字段逐个 setattr 到当前请求的内存 session 上，供后续 Flow 直接读取。
        setattr(session, key, value)
        # ▶ update_session 按字段白名单拼 UPDATE 并 commit；若抛错，下面的内存修改不会执行。
```

### 第 7 步 · 重讲与返回 — TeachingFlow

- **收到什么**：_LessonContext + TeachingMode
- **做什么**：调 TeachingAgent 流式生成 → 推 chunk → 落库对话 → 视觉决策 → 笔记建议。
- **交给谁**：SSE chunk / questions / diagram
- **代码位置**：`services/deep_learn/teaching_flow.py:106`
- **术语白话**：TeachingMode：normal / expand / reteach / review_weak / probe_stuck。
- **数据变化**：`recent_turns += assistant + questions`

```python
    async def run(
        self, ctx: _LessonContext, mode: TeachingMode
    ) -> AsyncGenerator[str, None]:
        session = ctx.session
        yield self._enter_state(session, TEACHING)
        # ▶ 将状态切到 TEACHING 并推送 state_change 帧。
        idx = session.current_concept_index
        current_concept = ctx.current_concept()

        yield _sse("assistant_start")
        # ▶ 推送 assistant_start，前端据此新建一条空白的 AI 消息气泡。
        streamed_content = ""
        try:
            output = None
            async for item in self._service.teaching_agent.stream_run(
            # ▶ 调用 TeachingAgent.stream_run，传入当前概念、难度、弱点、最近 8 条对话与三类记忆上下文。
                node_name=ctx.node_meta["node_name"],
                node_why=ctx.node_meta["node_why"],
                current_concept=current_concept,
                concept_index=idx,
                total_concepts=len(ctx.display_concepts()),
                difficulty_level=session.difficulty_level,
                # ▶ 使用刚刚更新后的 difficulty_level（答错降难度后，重讲会自动用更浅的粒度）。
                weak_points=session.weak_points,
                recent_turns=session.recent_turns[-RECENT_TURNS_WINDOW:],
                mode=mode,
                memory_context=self._build_memory(session),
                # ▶ 实时构建长期/情景/程序记忆摘要，让重讲针对该学生的历史薄弱点。
                language=ctx.language,
            ):
                if item.get("type") == "content":
                # ▶ 模型每产出一段 content 事件，立即累加到 streamed_content。
                    text = item.get("text", "")
                    streamed_content += text
                    yield _sse("chunk", text=text)
                    # ▶ 同时把该段文本编码为 SSE chunk 帧推给前端，实现逐句显示。
                elif item.get("type") == "done":
                    output = item.get("output")
            if output is None:
                raise ValueError("teaching stream ended without output")
        except _TEACHING_ERRORS as error:
            logger.error("TeachingAgent.run raised: %s", error)
            yield _error_sse(AI_ERROR, error)
            return

        async for event in self._emit_post_teaching(
        # ▶ 流结束后进入 _emit_post_teaching：检查问题、_enter_questioning 落库、视觉决策与笔记建议。
            ctx,
            idx=idx,
            current_concept=current_concept,
            output=output,
            streamed_content=streamed_content,
        ):
            yield event
```

#### 连线数据契约

| 连线 | 传递内容与代码位置 |
| --- | --- |
| d1 | POST /message → _load_owned_session<br>参数：session_id, user_id（来自 JWT）<br>返回：SessionState |
| session, meta | 路由 → DeepLearnService.stream_message<br>传入：session, node_meta, req.content, background_tasks, language<br>deep_learn.py:299 |
| Decision | DeepLearnService ↔ state_machine<br>decide_on_user_message(state) → Decision(next_state, action)<br>state_machine.py:86 |
| _persist | _persist_session → update_session<br>先执行 UPDATE deep_learn_sessions 并提交，再 setattr 更新内存对象<br>service.py:70 |
| assess | service → AssessmentFlow.run<br>is_test=False 时进入单概念判题<br>点击进入 L3 查看完整 7 步 › |
| 重讲 | AssessmentFlow → TeachingFlow<br>连错 2 次时以 teach_mode='probe_stuck' 自动重讲<br>assessment_flow.py:140 |
| d7 | AssessmentFlow → MemoryUpdateService.fire<br>concept_passed → mastered_concepts；concept_failed_twice → weak_concepts |
| d8 | TeachingFlow / AssessmentFlow → SSE 输出<br>重讲 chunk 与 questions 逐帧流出 |


## L3 · 深学作答判题流程（7 步）

场景：学生在「链式法则」上第 2 次答错（prev_wrong_count = 1）

### 第 1 步 · 接收请求 — /message

- **收到什么**：POST /sessions/s_1/message，JWT → user_id="u_1"，Body {content:"把 f 和 g 的导数相乘", language:"zh-CN"}。
- **做什么**：Pydantic 校验 MessageRequest，调用 _load_owned_session。
- **交给谁**：步骤 ② 读取会话与节点。
- **代码位置**：`routers/deep_learn.py:291`
- **术语白话**：JWT：登录时签发的加密凭证，后端据此识别用户。
- **数据变化**：`请求进入 send_message()`；`解析出 user_id = "u_1"`

```python
@router.post("/sessions/{session_id}/message")
async def send_message(
    session_id: str,
    req: MessageRequest,
    http_request: Request,
    background_tasks: BackgroundTasks,
    user_id: str = Depends(get_current_user_id),
    # ▶ Depends 在进函数前先校验 JWT 并解析出 user_id；未带有效 Token 直接返回 401。
):
    session = _load_owned_session(session_id, user_id)
    # ▶ 按 session_id + user_id 查 deep_learn_sessions，查不到返回 404，防止越权访问他人会话。
    node_meta = await _load_localized_meta(session, req.language)
    # ▶ 读取 nodes 的 name/why/what；若界面为英文则调 NodeLocalizer 翻译概念列表，中文直接用原值。
    stream = get_deep_learn_service().stream_message(
    # ▶ 获取惰性单例 DeepLearnService，创建 stream_message 异步生成器（调用时暂未执行，迭代时才运行）。
        session,
        node_meta,
        req.content,
        background_tasks=background_tasks,
        # ▶ 透传 FastAPI BackgroundTasks，供测试通过后的情景/程序记忆后台聚合使用。
        language=req.language,
    )
    return StreamingResponse(
    # ▶ StreamingResponse 以 text/event-stream 持续把生成器 yield 的字符串推给浏览器。
        _traced_sse_stream(
        # ▶ _traced_sse_stream 包裹原始流：每帧检查客户端是否断连，结束时把耗时与状态写入 session_trace_events。
            session=session,
            user_id=user_id,
            http_request=http_request,
            event_name="message",
            attributes={
                "language": req.language,
                "contentLength": len(req.content),
            },
            stream=stream,
        ),
        media_type=SSE_MEDIA_TYPE,
        headers=SSE_HEADERS,
    )
```

### 第 2 步 · 读会话节点 — 读取会话与节点

- **收到什么**：session_id="s_1", user_id="u_1"。
- **做什么**：按 id+user_id 查出会话（state=QUESTIONING, wrong=1）；读取节点概念列表。
- **交给谁**：DeepLearnService.stream_message(session, node_meta, content)。
- **代码位置**：`routers/deep_learn.py:128`
- **术语白话**：连接池：保存可复用的数据库连接，省得每次请求都重新建连。
- **数据变化**：`R deep_learn_sessions → state=QUESTIONING, wrong_count_current=1`；`R nodes → what=["链式法则", "反向传播"]`

```python
def _load_owned_session(session_id: str, user_id: str) -> SessionState:
# ▶ 接收路径里的 session_id 与 JWT 解析出的 user_id。
    with get_db_context() as db:
        _schema_guard.ensure(db)
        session = get_session_by_id(db, session_id=session_id, user_id=user_id)
        # ▶ 执行 SELECT * FROM deep_learn_sessions WHERE id=? AND user_id=?，非本人会话同样返回空。
    if not session:
    # ▶ 未查到记录时抛出 404 NOT_FOUND，不暴露会话是否属于别人。
        raise HTTPException(
            status_code=404,
            detail={"code": NOT_FOUND, "message": "会话不存在"},
        )
    return session


async def _load_localized_meta(session: SessionState, language: str) -> dict:
# ▶ 根据会话语言准备节点名称、学习原因和 what_list 概念列表。
    with get_db_context() as db:
    # ▶ 另起一个短连接读取 nodes 表的 name, why, what 三列。
        node_meta = fetch_node_meta(db, session.node_id)
    service = get_deep_learn_service()
    return await service.localize_node_meta(node_meta, language)
    # ▶ 交给 NodeLocalizer：zh-CN 直接返回原文，en-US 调 LLM 翻译并做进程内缓存。
```

### 第 3 步 · 状态与窗口 — recent_turns[-8:]

- **收到什么**：已有 8 条对话 + 新 user 回答。
- **做什么**：拼接后切片 [-8:] 保持 8 条，_persist_session 先 UPDATE 写库再更新内存。
- **交给谁**：AssessmentFlow.run(ctx, content)。
- **代码位置**：`services/deep_learn/service.py:341`
- **术语白话**：滑动窗口：只留最近 8 条对话，新消息进、最旧消息出。
- **数据变化**：`W recent_turns: 8 条 → 9 条 → 截断为最新 8 条`

```python
    async def stream_message(
        self,
        session: SessionState,
        node_meta: dict,
        content: str,
        background_tasks: Optional[BackgroundTasks] = None,
        language: str = ZH_CN,
    ) -> AsyncGenerator[str, None]:
        try:
            decision = decide_on_user_message(session.state)
            if decision.action == "assess_per_question":
                new_turns = (
                    session.recent_turns
                    + [{"role": "user", "content": content}]
                )[-RECENT_TURNS_WINDOW:]
                _persist_session(session, recent_turns=new_turns)
                async for event in self._run_assessment(
                # ▶ 把上下文与学生回答交给 AssessmentFlow.run，逐事件向外 yield。
                    session,
                    node_meta,
                    content,
                    is_test=session.state == TESTING,
                    # ▶ 通过 session.state == TESTING 区分是单概念问答还是综合测试作答。
                    background_tasks=background_tasks,
                    language=language,
                ):
                    yield event
            else:
                yield _error_sse(
                # ▶ 状态非法（如正在讲课中）时返回 INVALID_STATE 错误帧，且不会写入对话记录。
                    "INVALID_STATE",
                    f"cannot handle message in state {session.state}",
                    # ▶ 纯函数 decide_on_user_message(session.state) 只根据当前状态算出 Decision，不碰数据库。
                )
                # ▶ 只有 QUESTIONING（或 TESTING）状态才返回 assess_per_question；其余状态走 else 拒绝。
        except Exception as error:
        # ▶ 把用户回答追加到 recent_turns 末尾，再用 [-8:] 截断，保持最多 8 条对话窗口。
            logger.exception("stream_message error")
            yield _error_sse(INTERNAL_ERROR, error)
        finally:
        # ▶ 无论成功、业务拒绝还是异常，finally 都保证最后发送一帧 done，让前端结束 loading。
            yield _sse("done")
            # ▶ _persist_session 先执行 UPDATE deep_learn_sessions 提交，再把 new_turns 同步到内存 session 对象。
```

```python
def _persist_session(session: SessionState, **fields: Any) -> None:
    """Write session fields atomically to DB, then mirror onto memory."""
    with get_db_context() as db:
        update_session(db, session.id, **fields)
    for key, value in fields.items():
    # ▶ 通过 get_db_context 从连接池借出一个连接。；数据库已提交，将相同字段逐个 setattr 到当前请求的内存 session 上，供后续 Flow 直接读取。
        setattr(session, key, value)
        # ▶ update_session 按字段白名单拼 UPDATE 并 commit；若抛错，下面的内存修改不会执行。
```

### 第 4 步 · 切入评估态 — 判题 Agent

- **收到什么**：concept="链式法则", answer, prev_wrong_count=1。
- **做什么**：先拦截过短/抄题；调 LLM（temp=0.3）；normalize 将 quality_score<0.65 判错，wrong_count=2。
- **交给谁**：返回 AssessmentPerQuestionOutput。
- **代码位置**：`agents/assessment_per_question.py:107`
- **术语白话**：启发式拦截：先用字数与文本重合度挡掉敷衍作答，省一次模型调用。
- **数据变化**：`④ state → EVALUATING`；`⑤ LLM 返回 is_correct=false, delta=-1, weak=["误用乘法法则"]`；`normalize → wrong_count=2`

```python
    async def run(
        self, ctx: _LessonContext, user_answer: str, *, is_test: bool
    ) -> AsyncGenerator[str, None]:
        session = ctx.session
        yield self._enter_state(
        # ▶ 先把状态从 QUESTIONING 切到 EVALUATING（写库并推送 state_change 帧）。
            session, EVALUATING_TEST if is_test else EVALUATING
        )
        current_concept = ctx.current_concept()
        # ▶ 取出当前正在学习的概念名称作为本题考查点。
        q_idx = session.test_current_index
        has_test_question = is_test and q_idx < len(session.test_questions)
        question = (
            session.test_questions[q_idx]
            if has_test_question
            else current_concept
        )

        try:
            result = await self._service.assessment_per_q.run(
            # ▶ 调用 AssessmentPerQuestionAgent，传入概念、学生回答、历史连错数与已知弱点。
                concept=current_concept,
                question=question,
                user_answer=user_answer,
                prev_wrong_count=session.wrong_count_current,
                weak_points=session.weak_points,
                language=ctx.language,
                operation_id=(
                    f"{session.id}:test-assessment:{q_idx}:"
                    f"{session.wrong_count_current}"
                    if is_test
                    else f"{session.id}:assessment:{session.current_concept_index}:"
                    f"{session.wrong_count_current}"
                ),
            )
            # ▶ 按会话、题目位置和连错数生成 operation 前缀，供 nextloop 恢复与结果去重。
        except _AGENT_ERRORS as error:
            logger.error("AssessmentPerQuestionAgent raised: %s", error)
            yield _error_sse(AI_ERROR, error)
            return

        yield _sse(
        # ▶ 第一时间把判题结果（对错、讲解、反馈）作为 assessment 帧推给前端。
            "assessment",
            is_correct=result.is_correct,
            explanation=result.explanation,
            feedback=result.feedback,
        )
        update = _AssessmentUpdate.from_result(session, result)
        # ▶ _AssessmentUpdate.from_result 计算合并去重后的弱点列表与钳制后的难度等级。
        if is_test:
            step = self._test_flow.advance_test(
                ctx,
                result=result,
                question=question,
                user_answer=user_answer,
                update=update,
            )
        else:
            session.wrong_count_current = result.wrong_count
            # ▶ 同步更新内存中的 wrong_count_current，供下一步分支判断使用。
            step = self._advance_concept_step(ctx, result=result, update=update)
            # ▶ 进入 _advance_concept_step，处理答对推进或答错分支。
        async for event in step:
            yield event
```

### 第 5 步 · LLM 判题 — 判题 Agent

- **收到什么**：concept="链式法则", answer, prev_wrong_count=1。
- **做什么**：先拦截过短/抄题；调 LLM（temp=0.3）；normalize 将 quality_score<0.65 判错，wrong_count=2。
- **交给谁**：返回 AssessmentPerQuestionOutput。
- **代码位置**：`agents/assessment_per_question.py:107`
- **术语白话**：启发式拦截：先用字数与文本重合度挡掉敷衍作答，省一次模型调用。
- **数据变化**：`④ state → EVALUATING`；`⑤ LLM 返回 is_correct=false, delta=-1, weak=["误用乘法法则"]`；`normalize → wrong_count=2`

```python
    async def run(
        self,
        *,
        concept: str,
        question: str,
        user_answer: str,
        prev_wrong_count: int,
        weak_points: list[str],
        language: str = ZH_CN,
        operation_id: str | None = None,
    ) -> AssessmentPerQuestionOutput:
        is_chinese = language == ZH_CN
        if _looks_too_thin(user_answer) or _looks_like_question_copy(
        # ▶ 不调模型先做两道检查：回答过短（_looks_too_thin）或直接照抄题目（_looks_like_question_copy）。
            question, user_answer
        ):
            return _heuristic_rejection(
            # ▶ 命中拦截时直接返回本地生成的拒绝反馈，省去一次 LLM 调用，wrong_count 照常 +1。
                is_chinese=is_chinese,
                is_copy=not _looks_too_thin(user_answer),
                prev_wrong_count=prev_wrong_count,
            )

        system_prompt = apply_response_language(
        # ▶ 加载 deep_learn_assessment_per_question.json，并追加中英文输出与保持 JSON 键名不变的指令。
            self._get_system_prompt(),
            language,
            json_mode=True,
        )
        user_prompt = (
            f"[概念] {concept}\n"
            f"[题目] {question}\n"
            f"[用户回答] {user_answer}\n"
            f"[当前累计错误次数] {prev_wrong_count}\n"
            f"[已记录弱点] {weak_points}"
        )
        try:
            if self.executor is not None:
            # ▶ 调用 UnifiedLLMClient.chat_json，temperature=0.3 降低判题随机性，max_tokens=800。
                from services.agent_runtime.engine import AgentExecutionRequest

                digest = hashlib.sha256(user_prompt.encode("utf-8")).hexdigest()[:16]
                operation_id = f"{operation_id or 'assessment'}:{digest}"
                response = await self.executor(
                    AgentExecutionRequest(
                        session_id=f"deep-learn:{operation_id}",
                        operation_id=operation_id,
                        agent_role="assessment_per_question",
                        input=user_prompt,
                        system_prompt=system_prompt,
                        temperature=0.3,
                        max_tokens=800,
                        input_refs={
                            "kind": "assessment_answer",
                            "id": operation_id,
                            "version": prev_wrong_count,
                        },
                    )
                )
                raw = json.loads(response)
            else:
                raw = await get_llm_client().chat_json(
                    system_prompt=system_prompt,
                    user_prompt=user_prompt,
                    temperature=0.3,
                    max_tokens=800,
                )
            output = AssessmentPerQuestionOutput(**raw)
            # ▶ nextloop 模式把用户提示摘要加入 operation，确保不同回答不会被误判为同一次执行。
            return output.normalize(prev_wrong_count=prev_wrong_count)
            # ▶ normalize 校准：quality_score < 0.65 强制判错，wrong_count = prev_wrong_count + 1，delta 限制在 -1/0/1。
        except (LLMServiceError, ValueError, TypeError) as e:
            logger.error("AssessmentPerQuestionAgent failed: %s", e)
            explanation = (
                "评估暂不可用"
                if is_chinese
                else "Assessment is temporarily unavailable."
            )
            return AssessmentPerQuestionOutput(
            # ▶ 模型超时或返回非法 JSON 时兜底判为未通过，wrong_count + 1，保证流程不卡死。
                is_correct=False,
                quality_score=0.0,
                explanation=explanation,
                feedback="",
                wrong_count=prev_wrong_count + 1,
            )
```

```python
    async def run(
        self, ctx: _LessonContext, user_answer: str, *, is_test: bool
    ) -> AsyncGenerator[str, None]:
        session = ctx.session
        yield self._enter_state(
        # ▶ 先把状态从 QUESTIONING 切到 EVALUATING（写库并推送 state_change 帧）。
            session, EVALUATING_TEST if is_test else EVALUATING
        )
        current_concept = ctx.current_concept()
        # ▶ 取出当前正在学习的概念名称作为本题考查点。
        q_idx = session.test_current_index
        has_test_question = is_test and q_idx < len(session.test_questions)
        question = (
            session.test_questions[q_idx]
            if has_test_question
            else current_concept
        )

        try:
            result = await self._service.assessment_per_q.run(
            # ▶ 调用 AssessmentPerQuestionAgent，传入概念、学生回答、历史连错数与已知弱点。
                concept=current_concept,
                question=question,
                user_answer=user_answer,
                prev_wrong_count=session.wrong_count_current,
                weak_points=session.weak_points,
                language=ctx.language,
                operation_id=(
                    f"{session.id}:test-assessment:{q_idx}:"
                    f"{session.wrong_count_current}"
                    if is_test
                    else f"{session.id}:assessment:{session.current_concept_index}:"
                    f"{session.wrong_count_current}"
                ),
            )
            # ▶ 按会话、题目位置和连错数生成 operation 前缀，供 nextloop 恢复与结果去重。
        except _AGENT_ERRORS as error:
            logger.error("AssessmentPerQuestionAgent raised: %s", error)
            yield _error_sse(AI_ERROR, error)
            return

        yield _sse(
        # ▶ 第一时间把判题结果（对错、讲解、反馈）作为 assessment 帧推给前端。
            "assessment",
            is_correct=result.is_correct,
            explanation=result.explanation,
            feedback=result.feedback,
        )
        update = _AssessmentUpdate.from_result(session, result)
        # ▶ _AssessmentUpdate.from_result 计算合并去重后的弱点列表与钳制后的难度等级。
        if is_test:
            step = self._test_flow.advance_test(
                ctx,
                result=result,
                question=question,
                user_answer=user_answer,
                update=update,
            )
        else:
            session.wrong_count_current = result.wrong_count
            # ▶ 同步更新内存中的 wrong_count_current，供下一步分支判断使用。
            step = self._advance_concept_step(ctx, result=result, update=update)
            # ▶ 进入 _advance_concept_step，处理答对推进或答错分支。
        async for event in step:
            yield event
```

### 第 6 步 · 合并状态写库 — 合并学习者状态（_AssessmentUpdate）

- **收到什么**：session 当前状态 + 判题输出。
- **做什么**：dict.fromkeys 合并弱点去重；max(1,min(5,...)) 钳制难度；一次 UPDATE 写回 4 个字段。
- **交给谁**：写入 deep_learn_sessions + user_learning_profile。
- **代码位置**：`services/deep_learn/lesson_context.py:88`
- **术语白话**：钳制（Clamp）：把数值限制在合法区间，难度最低 1、最高 5。
- **数据变化**：`W difficulty_level: 3 → 2`；`W weak_points: ["链式求导"] → ["链式求导","误用乘法法则"]`；`W wrong_count_current: 1 → 2`；`W concepts_status["0"]: current → failed`

```python
@dataclass(frozen=True)
class _AssessmentUpdate:
    """Merged learner-model changes produced by one assessment."""

    weak_points: list[str]
    difficulty_level: int

    @classmethod
    def from_result(
        cls, session: SessionState, result: AssessmentPerQuestionOutput
    ) -> _AssessmentUpdate:
        merged_weak = list(
        # ▶ dict.fromkeys([*旧弱点, *新弱点]) 保留原顺序并自动去除重复弱点。
            dict.fromkeys([*session.weak_points, *result.update_weak_points])
        )
        difficulty = max(
        # ▶ 用 max(1, min(5, 当前难度 + delta)) 把难度钳制在 1 到 5 之间，防止越界。
            _MIN_DIFFICULTY,
            min(
                _MAX_DIFFICULTY,
                session.difficulty_level + result.difficulty_delta,
            ),
        )
        # ▶ 返回冻结的 _AssessmentUpdate（仅包含弱点列表与难度两个派生值）。
        return cls(weak_points=merged_weak, difficulty_level=difficulty)
```

```python
@dataclass(frozen=True)
class _ConceptOutcome:
    """Complete state transition for the active concept after assessment."""

    idx: int
    status: str
    wrong_count: int
    update: _AssessmentUpdate
    next_state: Optional[DeepLearnState] = None


def _apply_concept_outcome(
    session: SessionState, outcome: _ConceptOutcome, persist: PersistFn
) -> None:
    concepts_status = {
    # ▶ 浅拷贝 concepts_status 字典，只覆盖当前概念下标对应的状态。
        **session.concepts_status,
        str(outcome.idx): outcome.status,
    }
    fields: dict[str, Any] = {
    # ▶ 将连错数、概念状态、弱点、难度装进同一个 fields 字典，合并为一条 UPDATE。
        "wrong_count_current": outcome.wrong_count,
        "concepts_status": concepts_status,
        "weak_points": outcome.update.weak_points,
        "difficulty_level": outcome.update.difficulty_level,
    }
    if outcome.next_state:
        fields["state"] = outcome.next_state
    persist(session, **fields)
    # ▶ 通过 persist（即 _persist_session）一次提交数据库并同步内存。
```

### 第 7 步 · 重讲与 SSE — TeachingFlow

- **收到什么**：teach_mode="probe_stuck"。
- **做什么**：换角度流式重讲当前概念，切句推送 chunk，附检查问题，状态切回 QUESTIONING。
- **交给谁**：SSE 帧流芯片链 → done。
- **代码位置**：`services/deep_learn/teaching_flow.py:106`
- **术语白话**：切句：按标点把长讲解分成小段，学生边读边收。
- **数据变化**：`W state: TEACHING → QUESTIONING`；`W recent_turns += assistant + questions`

```python
    async def run(
        self, ctx: _LessonContext, mode: TeachingMode
    ) -> AsyncGenerator[str, None]:
        session = ctx.session
        yield self._enter_state(session, TEACHING)
        # ▶ 将状态切到 TEACHING 并推送 state_change 帧。
        idx = session.current_concept_index
        current_concept = ctx.current_concept()

        yield _sse("assistant_start")
        # ▶ 推送 assistant_start，前端据此新建一条空白的 AI 消息气泡。
        streamed_content = ""
        try:
            output = None
            async for item in self._service.teaching_agent.stream_run(
            # ▶ 调用 TeachingAgent.stream_run，传入当前概念、难度、弱点、最近 8 条对话与三类记忆上下文。
                node_name=ctx.node_meta["node_name"],
                node_why=ctx.node_meta["node_why"],
                current_concept=current_concept,
                concept_index=idx,
                total_concepts=len(ctx.display_concepts()),
                difficulty_level=session.difficulty_level,
                # ▶ 使用刚刚更新后的 difficulty_level（答错降难度后，重讲会自动用更浅的粒度）。
                weak_points=session.weak_points,
                recent_turns=session.recent_turns[-RECENT_TURNS_WINDOW:],
                mode=mode,
                memory_context=self._build_memory(session),
                # ▶ 实时构建长期/情景/程序记忆摘要，让重讲针对该学生的历史薄弱点。
                language=ctx.language,
            ):
                if item.get("type") == "content":
                # ▶ 模型每产出一段 content 事件，立即累加到 streamed_content。
                    text = item.get("text", "")
                    streamed_content += text
                    yield _sse("chunk", text=text)
                    # ▶ 同时把该段文本编码为 SSE chunk 帧推给前端，实现逐句显示。
                elif item.get("type") == "done":
                    output = item.get("output")
            if output is None:
                raise ValueError("teaching stream ended without output")
        except _TEACHING_ERRORS as error:
            logger.error("TeachingAgent.run raised: %s", error)
            yield _error_sse(AI_ERROR, error)
            return

        async for event in self._emit_post_teaching(
        # ▶ 流结束后进入 _emit_post_teaching：检查问题、_enter_questioning 落库、视觉决策与笔记建议。
            ctx,
            idx=idx,
            current_concept=current_concept,
            output=output,
            streamed_content=streamed_content,
        ):
            yield event
```

#### 连线数据契约

| 连线 | 传递内容与代码位置 |
| --- | --- |
| POST | 浏览器 → send_message<br>POST /api/deep-learn/sessions/s_1/message<br>Body: {content, language:'zh-CN'} |
| a2 | _load_owned_session → PostgreSQL<br>R: SELECT * FROM deep_learn_sessions WHERE id=? AND user_id=? |
| session | send_message → stream_message<br>传入 SessionState, node_meta, content |
| 是 | 状态校验通过 → 追加 recent_turns<br>service.py:321 decision.action == 'assess_per_question' |
| 评估 | stream_message → AssessmentFlow.run → 判题 Agent<br>④ 先发 state_change(QUESTIONING→EVALUATING)<br>⑤ 调 AssessmentPerQuestionAgent.run |
| temp=0.3 | 判题 Agent → UnifiedLLMClient.chat_json<br>response_format={'type':'json_object'}, max_tokens=800 |
| Output | 判题输出 → _AssessmentUpdate.from_result<br>{is_correct:false, difficulty_delta:-1, update_weak_points:['误用乘法法则'], wrong_count:2} |
| a6b | _apply_concept_outcome → UPDATE deep_learn_sessions<br>同时 MemoryUpdateService.fire 写 user_learning_profile |
| 判错 | 合并后 → decide_on_assessment_done<br>wrong_count >= 2 → probe_stuck |
| 否 | wrong_count < 2 → show_commands |
| 是 | wrong_count >= 2 → TeachingFlow(probe_stuck)<br>assessment_flow.py:140 |
| a8 | TeachingFlow → SSE 帧流<br>chunk* → questions → state_change → done |


## L2 · AI 生成与对话子链路

routers/ai.py → AIService 门面 → 图谱流水线 / 上下文聊天 → LLM

### 第 1 步 · 生成请求 — /generate-graph(-v2)

- **收到什么**：目标、画像、learning_purpose
- **做什么**：StreamingResponse 推送 meta → node* → edges → done。
- **交给谁**：浏览器确认后调 POST /plans 落库
- **代码位置**：`routers/ai.py:208`
- **术语白话**：生成不落库：确认后才在 plans.py 一次事务写入。
- **数据变化**：`meta → node* → edges → done`

```python
class AIService:
    """AI service for learning goal parsing and graph generation"""

    def __init__(self, graph_facade: Optional[GraphGenerationFacade] = None):
        self.llm_client = get_llm_client()
        # ▶ 获取统一的 UnifiedLLMClient 单例（内部 Provider 采用惰性 SDK 初始化）。
        self.search_service = get_search_service()
        # ▶ 获取 SearchService 单例，用于资源推荐与联网聊天。
        self.graph_facade = graph_facade

    @property
    def _graph(self) -> GraphGenerationPipeline:
    # ▶ _graph 属性首次访问时才构造 GraphGenerationPipeline 并缓存。
        cached = self.__dict__.get("_graph_pipeline")
        if cached is None:
            cached = GraphGenerationPipeline(self)
            self._graph_pipeline = cached
        return cached

    @property
    def _chat(self) -> ContextualChatService:
    # ▶ _chat 属性首次访问时才构造 ContextualChatService 并缓存。
        cached = self.__dict__.get("_chat_service")
        if cached is None:
            cached = ContextualChatService(self)
            self._chat_service = cached
```

### 第 2 步 · AI 门面 — AIService（统一门面）

- **收到什么**：路由转发的方法调用
- **做什么**：统一包裹错误翻译与多语言参数，分发给子模块。
- **交给谁**：GraphGenerationPipeline / ContextualChatService
- **代码位置**：`services/ai_service.py:36`
- **术语白话**：门面：调用方无需关心内部拆分。
- **数据变化**：`_translate_ai_errors → AI_SERVICE_ERROR`

```python
class AIService:
    """AI service for learning goal parsing and graph generation"""

    def __init__(self, graph_facade: Optional[GraphGenerationFacade] = None):
        self.llm_client = get_llm_client()
        # ▶ 获取统一的 UnifiedLLMClient 单例（内部 Provider 采用惰性 SDK 初始化）。
        self.search_service = get_search_service()
        # ▶ 获取 SearchService 单例，用于资源推荐与联网聊天。
        self.graph_facade = graph_facade

    @property
    def _graph(self) -> GraphGenerationPipeline:
    # ▶ _graph 属性首次访问时才构造 GraphGenerationPipeline 并缓存。
        cached = self.__dict__.get("_graph_pipeline")
        if cached is None:
            cached = GraphGenerationPipeline(self)
            self._graph_pipeline = cached
        return cached

    @property
    def _chat(self) -> ContextualChatService:
    # ▶ _chat 属性首次访问时才构造 ContextualChatService 并缓存。
        cached = self.__dict__.get("_chat_service")
        if cached is None:
            cached = ContextualChatService(self)
            self._chat_service = cached
```

### 第 3 步 · 图谱流水线 — GraphGenerationPipeline

- **收到什么**：GraphGenSpec
- **做什么**：读取 generate_graph.json，校验修复节点与边。
- **交给谁**：UnifiedLLMClient
- **代码位置**：`services/ai_graph_pipeline.py:45`
- **术语白话**：兜底图谱：模型失败时由 fallback_graph.py 生成合法结构。
- **数据变化**：`GenerateGraphResponse`

```python
class AIService:
    """AI service for learning goal parsing and graph generation"""

    def __init__(self, graph_facade: Optional[GraphGenerationFacade] = None):
        self.llm_client = get_llm_client()
        # ▶ 获取统一的 UnifiedLLMClient 单例（内部 Provider 采用惰性 SDK 初始化）。
        self.search_service = get_search_service()
        # ▶ 获取 SearchService 单例，用于资源推荐与联网聊天。
        self.graph_facade = graph_facade

    @property
    def _graph(self) -> GraphGenerationPipeline:
    # ▶ _graph 属性首次访问时才构造 GraphGenerationPipeline 并缓存。
        cached = self.__dict__.get("_graph_pipeline")
        if cached is None:
            cached = GraphGenerationPipeline(self)
            self._graph_pipeline = cached
        return cached

    @property
    def _chat(self) -> ContextualChatService:
    # ▶ _chat 属性首次访问时才构造 ContextualChatService 并缓存。
        cached = self.__dict__.get("_chat_service")
        if cached is None:
            cached = ContextualChatService(self)
            self._chat_service = cached
```

### 第 4 步 · 调用大模型 — LLM API

- **收到什么**：Prompt + 参数
- **做什么**：统一重试与追踪
- **交给谁**：JSON / Token 流
- **代码位置**：`services/llm/client.py:429`
- **术语白话**：Prompt 外置：调提示词只改 JSON。
- **数据变化**：`W session_trace_events`

```python
    async def chat_json(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        temperature: Optional[float] = None,
        max_tokens: int = _DEFAULT_CHAT_MAX_TOKENS,
        model: Optional[str] = None,
        max_retries: Optional[int] = None,
    ) -> Dict[str, Any]:
        """Send a JSON-mode chat request and parse the JSON object response."""
        messages = [
            LLMMessage(role="system", content=system_prompt),
            LLMMessage(role="user", content=user_prompt),
        ]
        response = await self.chat(
        # ▶ 底层调用 self.chat，进入统一的 Provider 选择、超时与重试逻辑。
            messages=messages,
            temperature=temperature,
            response_format=_JSON_OBJECT_FORMAT,
            # ▶ 传入 response_format={'type': 'json_object'}，要求兼容模型只输出合法 JSON。
            max_tokens=max_tokens,
            model=model,
            max_retries=max_retries,
        )
        try:
            return json.loads(response.content, strict=False)
            # ▶ json.loads(..., strict=False) 兼容模型输出中的换行符，返回 Python dict。
        except json.JSONDecodeError as error:
        # ▶ 若模型仍输出了非 JSON 文本，包装成 LLMServiceError 交给上层 Agent 兜底。
            raise LLMServiceError(
                f"Failed to parse JSON response: {error}"
            ) from error
```

### 第 5 步 · SSE 逐节点返回 — /generate-graph(-v2)

- **收到什么**：目标、画像、learning_purpose
- **做什么**：StreamingResponse 推送 meta → node* → edges → done。
- **交给谁**：浏览器确认后调 POST /plans 落库
- **代码位置**：`routers/ai.py:208`
- **术语白话**：生成不落库：确认后才在 plans.py 一次事务写入。
- **数据变化**：`meta → node* → edges → done`

```python
class AIService:
    """AI service for learning goal parsing and graph generation"""

    def __init__(self, graph_facade: Optional[GraphGenerationFacade] = None):
        self.llm_client = get_llm_client()
        # ▶ 获取统一的 UnifiedLLMClient 单例（内部 Provider 采用惰性 SDK 初始化）。
        self.search_service = get_search_service()
        # ▶ 获取 SearchService 单例，用于资源推荐与联网聊天。
        self.graph_facade = graph_facade

    @property
    def _graph(self) -> GraphGenerationPipeline:
    # ▶ _graph 属性首次访问时才构造 GraphGenerationPipeline 并缓存。
        cached = self.__dict__.get("_graph_pipeline")
        if cached is None:
            cached = GraphGenerationPipeline(self)
            self._graph_pipeline = cached
        return cached

    @property
    def _chat(self) -> ContextualChatService:
    # ▶ _chat 属性首次访问时才构造 ContextualChatService 并缓存。
        cached = self.__dict__.get("_chat_service")
        if cached is None:
            cached = ContextualChatService(self)
            self._chat_service = cached
```

#### 连线数据契约

| 连线 | 传递内容与代码位置 |
| --- | --- |
| 门面调用 | routers/ai.py → get_ai_service()<br>AIService 为惰性单例 |
| ai-e2 | AIService._graph → GraphGenerationPipeline |
| ai-e3 | AIService._chat → ContextualChatService |
| ai-e4 | Pipeline → UnifiedLLMClient |
| ai-e5 | Chat → UnifiedLLMClient |


## L2 · 图谱节点状态更新子链路

归属校验 → 幂等快照 → 单事务并行写入

### 第 1 步 · 提交状态 — /nodes/{id}/status

- **收到什么**：{status:'learned'} + Idempotency-Key
- **做什么**：Pydantic NodeStatus 枚举校验。
- **交给谁**：get_owned_plan
- **代码位置**：`routers/graph.py:150`
- **术语白话**：枚举校验：非 unlearned/learned/skipped 直接 422。
- **数据变化**：`status=NodeStatus.learned`

```python
    if cached_response:
    # ▶ 若 Idempotency-Key 已有缓存响应，直接返回首次快照，防止网络重试重复记历史。
        return cached_response

    stored_node_id = resolve_stored_node_id(
        db, plan_id=plan_id, node_id=node_id
    )
    node = db.execute(
    # ▶ 确认该节点确实属于当前计划，避免跨计划篡改节点。
        "SELECT name FROM nodes WHERE id = ? AND plan_id = ?",
        # ▶ resolve_stored_node_id 同时接受原始 n1 与数据库 plan_id_n1，写入始终使用真实存储 ID。
        (stored_node_id, plan_id),
    ).fetchone()
    if not node:
        raise _http_error(404, NODE_NOT_FOUND, "Node not found")
        # ▶ 节点不存在时返回 404 NODE_NOT_FOUND。

    status_value = req.status.value
    with transaction(db):
    # ▶ 开启 transaction(db)：接下来的多条 UPDATE/INSERT 要么全部提交，要么整体回滚。
        db.execute(
            "UPDATE nodes SET status = ? WHERE id = ? AND plan_id = ?",
            (status_value, stored_node_id, plan_id),
        )
        progress, total = _refresh_plan_progress(db, plan_id)
        # ▶ _refresh_plan_progress 重新统计未跳过节点中的 learned 数量，写回 plans.progress/total。
        db.execute(
        # ▶ 向 learning_sessions 插入一条学习行为记录，供 AI 推荐下一节点使用。
            "INSERT INTO learning_sessions "
            "(id, user_id, plan_id, node_id, node_name, action) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (
                str(uuid.uuid4()),
                current_user_id,
                plan_id,
                stored_node_id,
                node["name"],
                status_value,
            ),
        )
        if status_value == "learned":
        # ▶ 若标记为 learned，把节点名称追加到 user_profiles.mastered_knowledge。
```

### 第 2 步 · 归属校验 — get_owned_plan

- **收到什么**：plan_id, current_user_id
- **做什么**：SELECT user_id FROM plans WHERE id=?
- **交给谁**：幂等键查询
- **代码位置**：`services/graph_nodes.py:17`
- **术语白话**：共享归属校验：graph/plans/notes 共用。
- **数据变化**：`R plans`

```python
    if cached_response:
    # ▶ 若 Idempotency-Key 已有缓存响应，直接返回首次快照，防止网络重试重复记历史。
        return cached_response

    stored_node_id = resolve_stored_node_id(
        db, plan_id=plan_id, node_id=node_id
    )
    node = db.execute(
    # ▶ 确认该节点确实属于当前计划，避免跨计划篡改节点。
        "SELECT name FROM nodes WHERE id = ? AND plan_id = ?",
        # ▶ resolve_stored_node_id 同时接受原始 n1 与数据库 plan_id_n1，写入始终使用真实存储 ID。
        (stored_node_id, plan_id),
    ).fetchone()
    if not node:
        raise _http_error(404, NODE_NOT_FOUND, "Node not found")
        # ▶ 节点不存在时返回 404 NODE_NOT_FOUND。

    status_value = req.status.value
    with transaction(db):
    # ▶ 开启 transaction(db)：接下来的多条 UPDATE/INSERT 要么全部提交，要么整体回滚。
        db.execute(
            "UPDATE nodes SET status = ? WHERE id = ? AND plan_id = ?",
            (status_value, stored_node_id, plan_id),
        )
        progress, total = _refresh_plan_progress(db, plan_id)
        # ▶ _refresh_plan_progress 重新统计未跳过节点中的 learned 数量，写回 plans.progress/total。
        db.execute(
        # ▶ 向 learning_sessions 插入一条学习行为记录，供 AI 推荐下一节点使用。
            "INSERT INTO learning_sessions "
            "(id, user_id, plan_id, node_id, node_name, action) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (
                str(uuid.uuid4()),
                current_user_id,
                plan_id,
                stored_node_id,
                node["name"],
                status_value,
            ),
        )
        if status_value == "learned":
        # ▶ 若标记为 learned，把节点名称追加到 user_profiles.mastered_knowledge。
```

### 第 3 步 · 幂等检查 — 幂等键 已存在 ?

- **收到什么**：Idempotency-Key
- **做什么**：命中则直接返回首次响应快照。
- **交给谁**：未命中 → 进入事务
- **代码位置**：`routers/graph.py:164`
- **术语白话**：幂等：网络重试不会重复记历史。
- **数据变化**：`R idempotency_keys`

```python
    if cached_response:
    # ▶ 若 Idempotency-Key 已有缓存响应，直接返回首次快照，防止网络重试重复记历史。
        return cached_response

    stored_node_id = resolve_stored_node_id(
        db, plan_id=plan_id, node_id=node_id
    )
    node = db.execute(
    # ▶ 确认该节点确实属于当前计划，避免跨计划篡改节点。
        "SELECT name FROM nodes WHERE id = ? AND plan_id = ?",
        # ▶ resolve_stored_node_id 同时接受原始 n1 与数据库 plan_id_n1，写入始终使用真实存储 ID。
        (stored_node_id, plan_id),
    ).fetchone()
    if not node:
        raise _http_error(404, NODE_NOT_FOUND, "Node not found")
        # ▶ 节点不存在时返回 404 NODE_NOT_FOUND。

    status_value = req.status.value
    with transaction(db):
    # ▶ 开启 transaction(db)：接下来的多条 UPDATE/INSERT 要么全部提交，要么整体回滚。
        db.execute(
            "UPDATE nodes SET status = ? WHERE id = ? AND plan_id = ?",
            (status_value, stored_node_id, plan_id),
        )
        progress, total = _refresh_plan_progress(db, plan_id)
        # ▶ _refresh_plan_progress 重新统计未跳过节点中的 learned 数量，写回 plans.progress/total。
        db.execute(
        # ▶ 向 learning_sessions 插入一条学习行为记录，供 AI 推荐下一节点使用。
            "INSERT INTO learning_sessions "
            "(id, user_id, plan_id, node_id, node_name, action) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (
                str(uuid.uuid4()),
                current_user_id,
                plan_id,
                stored_node_id,
                node["name"],
                status_value,
            ),
        )
        if status_value == "learned":
        # ▶ 若标记为 learned，把节点名称追加到 user_profiles.mastered_knowledge。
```

### 第 4 步 · 事务并行写入 — transaction(db) 原子写入

- **收到什么**：校验通过的节点与状态
- **做什么**：同一事务更新节点、重算进度、记学习历史、同步已掌握知识并保存幂等快照。
- **交给谁**：COMMIT → 返回最新进度 JSON
- **代码位置**：`routers/graph.py:181`
- **术语白话**：原子性：任何一步失败整体回滚。
- **数据变化**：`W nodes, plans, learning_sessions, user_profiles, idempotency_keys`

```python
    if cached_response:
    # ▶ 若 Idempotency-Key 已有缓存响应，直接返回首次快照，防止网络重试重复记历史。
        return cached_response

    stored_node_id = resolve_stored_node_id(
        db, plan_id=plan_id, node_id=node_id
    )
    node = db.execute(
    # ▶ 确认该节点确实属于当前计划，避免跨计划篡改节点。
        "SELECT name FROM nodes WHERE id = ? AND plan_id = ?",
        # ▶ resolve_stored_node_id 同时接受原始 n1 与数据库 plan_id_n1，写入始终使用真实存储 ID。
        (stored_node_id, plan_id),
    ).fetchone()
    if not node:
        raise _http_error(404, NODE_NOT_FOUND, "Node not found")
        # ▶ 节点不存在时返回 404 NODE_NOT_FOUND。

    status_value = req.status.value
    with transaction(db):
    # ▶ 开启 transaction(db)：接下来的多条 UPDATE/INSERT 要么全部提交，要么整体回滚。
        db.execute(
            "UPDATE nodes SET status = ? WHERE id = ? AND plan_id = ?",
            (status_value, stored_node_id, plan_id),
        )
        progress, total = _refresh_plan_progress(db, plan_id)
        # ▶ _refresh_plan_progress 重新统计未跳过节点中的 learned 数量，写回 plans.progress/total。
        db.execute(
        # ▶ 向 learning_sessions 插入一条学习行为记录，供 AI 推荐下一节点使用。
            "INSERT INTO learning_sessions "
            "(id, user_id, plan_id, node_id, node_name, action) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (
                str(uuid.uuid4()),
                current_user_id,
                plan_id,
                stored_node_id,
                node["name"],
                status_value,
            ),
        )
        if status_value == "learned":
        # ▶ 若标记为 learned，把节点名称追加到 user_profiles.mastered_knowledge。
```

### 第 5 步 · 返回进度 JSON — /nodes/{id}/status

- **收到什么**：{status:'learned'} + Idempotency-Key
- **做什么**：Pydantic NodeStatus 枚举校验。
- **交给谁**：get_owned_plan
- **代码位置**：`routers/graph.py:150`
- **术语白话**：枚举校验：非 unlearned/learned/skipped 直接 422。
- **数据变化**：`status=NodeStatus.learned`

```python
    if cached_response:
    # ▶ 若 Idempotency-Key 已有缓存响应，直接返回首次快照，防止网络重试重复记历史。
        return cached_response

    stored_node_id = resolve_stored_node_id(
        db, plan_id=plan_id, node_id=node_id
    )
    node = db.execute(
    # ▶ 确认该节点确实属于当前计划，避免跨计划篡改节点。
        "SELECT name FROM nodes WHERE id = ? AND plan_id = ?",
        # ▶ resolve_stored_node_id 同时接受原始 n1 与数据库 plan_id_n1，写入始终使用真实存储 ID。
        (stored_node_id, plan_id),
    ).fetchone()
    if not node:
        raise _http_error(404, NODE_NOT_FOUND, "Node not found")
        # ▶ 节点不存在时返回 404 NODE_NOT_FOUND。

    status_value = req.status.value
    with transaction(db):
    # ▶ 开启 transaction(db)：接下来的多条 UPDATE/INSERT 要么全部提交，要么整体回滚。
        db.execute(
            "UPDATE nodes SET status = ? WHERE id = ? AND plan_id = ?",
            (status_value, stored_node_id, plan_id),
        )
        progress, total = _refresh_plan_progress(db, plan_id)
        # ▶ _refresh_plan_progress 重新统计未跳过节点中的 learned 数量，写回 plans.progress/total。
        db.execute(
        # ▶ 向 learning_sessions 插入一条学习行为记录，供 AI 推荐下一节点使用。
            "INSERT INTO learning_sessions "
            "(id, user_id, plan_id, node_id, node_name, action) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (
                str(uuid.uuid4()),
                current_user_id,
                plan_id,
                stored_node_id,
                node["name"],
                status_value,
            ),
        )
        if status_value == "learned":
        # ▶ 若标记为 learned，把节点名称追加到 user_profiles.mastered_knowledge。
```

#### 连线数据契约

| 连线 | 传递内容与代码位置 |
| --- | --- |
| g-e1 | update_node_status → get_owned_plan |
| g-e2 | 归属通过 → get_idempotent_response |
| 未命中 | 进入 transaction(db) |
