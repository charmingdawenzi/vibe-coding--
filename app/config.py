"""集中管理配置：.env 适合本地开发，系统环境变量优先级更高。

以文件位置计算根目录，避免从 VS Code 和不同目录启动时找不到 .env。
Settings 是不可变配置对象；启动时读取一次，修改密钥后需要重启。
"""
import os
from dataclasses import dataclass
from pathlib import Path
from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parent.parent


@dataclass(frozen=True)
class Settings:
    api_key: str = ""
    base_url: str = "https://api.deepseek.com"
    model: str = "deepseek-flash"
    proxy: str = ""
    system_prompt: str = "你是大蚊子学agent，一个耐心、清晰、可靠的中文AI助手。"

    @classmethod
    def load(cls) -> "Settings":
        # 后面的字典覆盖前面的同名键：环境变量优先于文件。
        values = {**dotenv_values(ROOT / ".env"), **os.environ}
        # 用显式白名单映射，避免把无关环境变量混入应用配置。
        return cls(**{
            field: values.get(env, default) or default
            for field, env, default in [
                ("api_key", "DEEPSEEK_API_KEY", ""),
                ("base_url", "DEEPSEEK_BASE_URL", cls.base_url),
                ("model", "DEEPSEEK_MODEL", cls.model),
                ("proxy", "DEEPSEEK_PROXY", ""),
                ("system_prompt", "SYSTEM_PROMPT", cls.system_prompt),
            ]
        })


