"""应用入口：组装配置、连接池、路由和静态网页。

运行：python -m uvicorn app.main:app --reload
create_app 工厂允许测试注入配置和 HTTP 模拟器，测试无需真实 API 密钥。
"""
from contextlib import asynccontextmanager
import httpx
from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from app.config import ROOT, Settings
from app.api.chat import router


def create_app(settings: Settings | None = None, transport=None) -> FastAPI:
    settings = settings or Settings.load()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # 一个进程共享一个客户端；应用关闭时自动释放连接池。
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(180, connect=15), transport=transport,
            # 不隐式读取电脑上的代理变量，避免 socks:// 等无效配置使应用无法启动。
            # 如需代理，显式设置 .env 中的 DEEPSEEK_PROXY（如 http://127.0.0.1:7897）。
            trust_env=False, proxy=settings.proxy or None,
        ) as client:
            app.state.client = client
            yield

    app = FastAPI(title="大蚊子学agent", version="1.0.0", lifespan=lifespan)
    app.state.settings = settings
    app.include_router(router)
    # 仅暴露 static 文件夹，项目根目录和 .env 无法经静态路由访问。
    app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")

    @app.get("/", include_in_schema=False)
    async def index():
        return FileResponse(ROOT / "static/index.html")

    return app


app = create_app()
