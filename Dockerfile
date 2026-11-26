# CloudBase 容器部署说明：平台会按照这个文件准备 Python、安装依赖并启动网站。
# slim 是体积较小的官方 Python 镜像；容器里的 Python 独立于本地 .venv。
FROM python:3.12-slim

# 不生成 .pyc 缓存；日志立即输出，方便在平台控制台查看。
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

# 先安装依赖，再复制源码：只改源码时，可以复用之前的依赖安装层。
COPY requirements.txt ./
RUN python -m pip install --no-cache-dir -r requirements.txt

# 只复制运行必需的内容，密钥通过 CloudBase 的“环境变量”提供。
COPY app/ ./app/
COPY static/ ./static/

# 使用普通用户运行应用。项目不需要把对话写入服务器磁盘。
USER 10001:10001

# 这里声明的是容器端口；CloudBase 控制台的服务端口也要填写 8080。
EXPOSE 8080

# 直接启动前后端共用的 FastAPI 应用，云端不使用开发模式 --reload。
CMD ["python", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080"]
