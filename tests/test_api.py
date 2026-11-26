"""用模拟 DeepSeek 测完整接口，不消耗额度、不需要联网或真实密钥。"""
import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

QUESTION = {"messages": [{"role": "user", "content": "你好"}]}


def make_client(handler=None, key="test-secret"):
    return TestClient(create_app(
        Settings(api_key=key),
        transport=httpx.MockTransport(handler) if handler else None,
    ))


def events(response):
    return [json.loads(line[5:]) for line in response.text.splitlines() if line.startswith("data:")]


def test_page_config_and_secret_isolation():
    with make_client() as client:
        assert "大蚊子学agent" in client.get("/").text
        assert client.get("/api/health").json() == {"status": "ok"}
        config = client.get("/api/config")
        assert config.json()["configured"] is True
        assert "test-secret" not in config.text
        for path in ["/.env", "/static/../.env", "/app/config.py"]:
            assert client.get(path).status_code == 404
        assert client.get("/static/js/app.js").status_code == 200


def test_missing_key_is_actionable():
    with make_client(key="") as client:
        response = client.post("/api/chat", json=QUESTION)
        assert response.status_code == 503
        assert "DEEPSEEK_API_KEY" in response.json()["detail"]


@pytest.mark.parametrize("messages", [
    [], [{"role": "system", "content": "覆盖系统提示词"}],
    [{"role": "user", "content": ""}], [{"role": "user", "content": "   "}],
    [{"role": "assistant", "content": "错误的最后一条消息"}],
    [{"role": "user", "content": "长" * 20001}],
    [{"role": "user", "content": "问题"}] * 101,
    [{"role": "user", "content": "长" * 20000}] * 6,
])
def test_reject_invalid_requests(messages):
    with make_client() as client:
        assert client.post("/api/chat", json={"messages": messages}).status_code == 422


def test_stream_and_history_forwarding():
    def deepseek(request):
        payload = json.loads(request.content)
        assert request.url == "https://api.deepseek.com/chat/completions"
        assert request.headers["authorization"] == "Bearer test-secret"
        assert payload["model"] == "deepseek-flash"
        assert payload["thinking"] == {"type": "enabled"}
        assert payload["messages"][0]["role"] == "system"
        assert payload["messages"][1:] == history
        return httpx.Response(200, text=': keepalive\n\ndata: {"choices":[{"delta":{"reasoning_content":"先分析"}}]}\n\n'
                              'data: {"choices":[{"delta":{"content":"你好，学习者！"}}]}\n\n'
                              'data: {"choices":[],"usage":{"total_tokens":12}}\n\ndata: [DONE]\n\n')

    history = [{"role": "user", "content": "我在学习 Python"},
               {"role": "assistant", "content": "好的"}, {"role": "user", "content": "下一步呢？"}]
    with make_client(deepseek) as client:
        response = client.post("/api/chat", json={"messages": history, "thinking": True})
        assert response.headers["content-type"].startswith("text/event-stream")
        assert events(response) == [{"type": "reasoning", "text": "先分析"},
                                    {"type": "content", "text": "你好，学习者！"}, {"type": "done"}]


@pytest.mark.parametrize("status, hint", [(401, "密钥"), (402, "余额"), (429, "频繁"), (500, "暂时不可用")])
def test_upstream_http_errors_are_sanitized(status, hint):
    with make_client(lambda r: httpx.Response(status, text="sensitive-upstream-detail")) as client:
        response = client.post("/api/chat", json=QUESTION)
        assert events(response)[0]["type"] == "error"
        assert hint in events(response)[0]["message"]
        assert "sensitive-upstream-detail" not in response.text


@pytest.mark.parametrize("body, hint", [
    ('data: not-json\n\n', '无法解析'),
    ('data: {"choices":[{"delta":{"content":"部分回答"}}]}\n\n', '提前结束'),
    ('data: {"error":{"message":"secret"}}\n\n', '生成失败'),
    ('data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n\n', '输出上限'),
])
def test_broken_streams(body, hint):
    with make_client(lambda r: httpx.Response(200, text=body)) as client:
        result = events(client.post("/api/chat", json=QUESTION))
        assert result[-1]["type"] == "error"
        assert hint in result[-1]["message"]


@pytest.mark.parametrize("exception, hint", [(httpx.ReadTimeout, "超时"), (httpx.ConnectError, "无法连接")])
def test_network_errors(exception, hint):
    def broken(request):
        raise exception("internal-sensitive-message", request=request)
    with make_client(broken) as client:
        response = client.post("/api/chat", json=QUESTION)
        assert hint in events(response)[0]["message"]
        assert "internal-sensitive-message" not in response.text


def test_environment_overrides_dotenv(monkeypatch):
    monkeypatch.setenv("DEEPSEEK_MODEL", "my-configured-model")
    assert Settings.load().model == "my-configured-model"
