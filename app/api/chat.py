"""路由层只接收请求、检查配置、返回响应；模型调用交给服务层。"""
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from app.schemas import ChatRequest
from app.services.deepseek import stream_completion

router = APIRouter(prefix="/api", tags=["聊天"])


@router.get("/health")
async def health():
    return {"status": "ok"}


@router.get("/config")
async def config(request: Request):
    settings = request.app.state.settings
    # 白名单返回公开字段，绝不能直接序列化整个 Settings（包含密钥）。
    return {"name": "大蚊子学agent", "model": settings.model,
            "configured": bool(settings.api_key.strip())}


@router.post("/chat", response_class=StreamingResponse)
async def chat(body: ChatRequest, request: Request):
    settings = request.app.state.settings
    if not settings.api_key.strip():
        # 在流开始前的错误可以使用正常 HTTP 状态码。
        raise HTTPException(503, "请先在项目 .env 文件中填写 DEEPSEEK_API_KEY，然后重启服务。")
    # 流开始后 HTTP 头已经发送，因此上游错误通过 type=error 事件告知前端。
    return StreamingResponse(
        stream_completion(request.app.state.client, settings, body),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
