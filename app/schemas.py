"""请求模型是前后端之间的契约，Pydantic 自动校验并生成接口文档。

不允许客户端发送 system 角色，系统提示词由服务端统一设置。
限制消息数量及长度，避免无意中把无限增长的本地历史发送给模型。
"""
from typing import Literal
from pydantic import BaseModel, Field, model_validator


class Message(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=20000)


class ChatRequest(BaseModel):
    messages: list[Message] = Field(min_length=1, max_length=100)
    thinking: bool = False

    @model_validator(mode="after")
    def validate_history(self):
        if self.messages[-1].role != "user":
            raise ValueError("最后一条消息必须来自用户")
        if sum(len(m.content) for m in self.messages) > 100000:
            raise ValueError("对话过长，请新建对话")
        if any(not m.content.strip() for m in self.messages):
            raise ValueError("消息不能为空白")
        return self


