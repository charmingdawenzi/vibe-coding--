"""DeepSeek 适配层：把供应商 SSE 转换成前端稳定的事件协议。

httpx.AsyncClient 复用连接池。async for 不阻塞其他用户的请求。
生成器被浏览器取消时会退出 async with，关闭上游连接，不重试以免重复计费。
这里仅处理模型调用，不知道页面、localStorage 或 FastAPI 路由的细节。
"""
import json
import httpx
from app.config import Settings
from app.schemas import ChatRequest


def event(kind: str, **data) -> str:
    # JSON 序列化会转义文本内部换行，SSE 事件边界由末尾两个换行决定。
    return f"data: {json.dumps({'type': kind, **data}, ensure_ascii=False)}\n\n"


async def stream_completion(client: httpx.AsyncClient, settings: Settings, body: ChatRequest):
    payload = {
        "model": settings.model,
        "messages": [{"role": "system", "content": settings.system_prompt}]
        + [m.model_dump() for m in body.messages],
        "stream": True,
        "thinking": {"type": "enabled" if body.thinking else "disabled"},
    }
    try:
        async with client.stream(
            "POST", f"{settings.base_url.rstrip('/')}/chat/completions",
            headers={"Authorization": f"Bearer {settings.api_key}"},
            json=payload,
        ) as upstream:
            if upstream.is_error:
                # 不向浏览器转发上游原始响应，避免泄露认证信息。
                hints = {401: "API 密钥无效，请检查 .env 配置。",
                         402: "DeepSeek 账户余额不足，请充值后重试。",
                         429: "请求过于频繁，请稍后再试。"}
                yield event("error", message=hints.get(
                    upstream.status_code, f"DeepSeek 服务暂时不可用（{upstream.status_code}），请稍后重试。"))
                return
            # aiter_lines 负责网络字节到完整文本行的解码，跳过心跳等非 data 行。
            async for line in upstream.aiter_lines():
                if not line.startswith("data:"):
                    continue
                data = line[5:].strip()
                if data == "[DONE]":
                    yield event("done")
                    return
                if not data:
                    continue
                chunk = json.loads(data)
                if chunk.get("error"):
                    yield event("error", message="DeepSeek 生成失败，请稍后重试。")
                    return
                for choice in chunk.get("choices", []):
                    # 同一个片段可含思考或正文；usage 统计片段可能没有 choices。
                    delta = choice.get("delta") or {}
                    for key, kind in [("reasoning_content", "reasoning"), ("content", "content")]:
                        if delta.get(key):
                            yield event(kind, text=delta[key])
                    if choice.get("finish_reason") == "length":
                        yield event("error", message="回答已达到模型输出上限，可继续追问。")
                        return
            yield event("error", message="连接提前结束，请重试。")
    except httpx.TimeoutException:
        yield event("error", message="等待 DeepSeek 响应超时，请稍后重试。")
    except httpx.HTTPError:
        yield event("error", message="无法连接 DeepSeek，请检查网络和 DEEPSEEK_BASE_URL。")
    except (ValueError, TypeError, KeyError, AttributeError):
        yield event("error", message="DeepSeek 返回了无法解析的数据，请重试。")

