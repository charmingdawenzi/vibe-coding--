# 大蚊子学agent

一个可以在 VS Code 中运行、断点调试、逐层学习的对话 Agent 项目。Python / FastAPI 提供接口，DeepSeek 提供模型能力，原生 HTML、CSS、JavaScript 实现动态聊天网站。

不需要 Node.js、不设置注册登录、不接数据库。后端不保存会话，浏览器使用 `localStorage` 保存历史。当前实现对话、上下文和思考模式；还未加入工具调用、联网搜索或自动执行任务。

## 已实现的功能

- 中文响应式界面，支持桌面和手机、浅色和深色主题。
- 多轮上下文、流式输出、可折叠思考过程、停止生成、失败后重新生成。
- 新建、搜索、删除历史对话，复制回答、导出 Markdown。
- 密钥由服务端 `.env` 读取，不发送给浏览器；支持自定义模型和系统提示词。
- 请求校验、消息长度限制、超时及上游错误处理。
- 分层后端、模块化前端、中文注释、接口测试和 VS Code 调试配置。

## 在 VS Code 中开始

1. 使用 VS Code 打开本目录，或双击 `大蚊子学agent.code-workspace`。
2. 安装工作区推荐的 Python、Python Debugger、Pylance 扩展。
3. 在 VS Code 终端中运行下面的命令。本次开发已在当前目录创建 `.venv` 并安装后端、测试及调试依赖；换电脑时需要重新安装。

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
```

需要严格复用本次验证的后端与调试依赖版本时，可改为 `python -m pip install -r requirements-lock.txt`。锁定文件针对本次 Python 3.12 环境生成，不含浏览器测试工具。

在 Windows 上，创建环境使用 `py -m venv .venv`，PowerShell 激活使用 `.venv\Scripts\Activate.ps1`。本项目的 VS Code 任务路径按当前 Linux 环境配置，迁移 Windows 时将 `.venv/bin/python` 改为 `.venv/Scripts/python.exe`。

4. 打开项目根目录 `.env`，填写自己的密钥。文件已经创建，不必覆盖；`.env.example` 是可提交的模板。

```dotenv
DEEPSEEK_API_KEY=在这里填你的真实密钥
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-flash
```

5. 按 `Ctrl+Shift+P`，运行 **Python: Select Interpreter**，选择 `.venv/bin/python`。
6. 按 **F5**，选择“调试大蚊子学agent（FastAPI）”。服务启动后会尝试打开浏览器，也可以手动访问：

- 网页：<http://127.0.0.1:8000>
- 接口文档：<http://127.0.0.1:8000/docs>
- 健康检查：<http://127.0.0.1:8000/api/health>

命令行启动方式：

```bash
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

修改 Python 文件时 `--reload` 会自动重启。修改 `.env` 后请手动重启；修改网页后刷新浏览器。F5 配置刻意不启用重载，以便断点和进程对应关系容易理解。不要同时用 F5 和终端占用同一个端口。

## 目录与建议阅读顺序

```text
.
├── app/
│   ├── main.py               # ① 应用入口：创建服务、连接池、网页和路由
│   ├── config.py             # ② .env 与系统环境变量 → Settings
│   ├── schemas.py            # ③ Pydantic 定义和校验前端请求
│   ├── api/chat.py           # ④ HTTP 路由及流式响应
│   └── services/deepseek.py  # ⑤ 调用 DeepSeek、转换流事件、处理错误
├── static/
│   ├── index.html            # 页面结构
│   ├── styles.css            # 主题变量、布局与移动端适配
│   ├── logo.svg              # 本地矢量标志
│   └── js/
│       ├── app.js            # ⑥ 页面状态、事件绑定、消息渲染
│       ├── api.js            # ⑦ fetch 与 SSE 增量解析
│       ├── storage.js        # ⑧ 本地记录与模型上下文构造
│       └── markdown.js       # 安全的 Markdown 子集渲染
├── tests/test_api.py         # 模拟 DeepSeek 的自动化接口测试
├── docs/学习指南.md          # 分阶段读代码、断点操作及练习
├── docs/接口与设计.md        # 请求、流协议、数据流及实现取舍
├── .vscode/                 # F5、测试、开发任务与推荐扩展
├── .env                     # 本地密钥（被 Git 忽略）
├── .env.example             # 配置模板（不含密钥）
├── requirements.txt         # 后端依赖范围
└── requirements-dev.txt     # 后端 + 测试 + 调试依赖
```

## 测试与调试

```bash
source .venv/bin/activate
python -m pytest -v
```

接口测试不发真实 DeepSeek 请求，不消耗 API 额度。它们覆盖页面、静态资源、配置隔离、参数校验、多轮消息转发、流式回复、思考事件、错误、超时及流中断。

可选的浏览器交互检查（先保持 FastAPI 服务运行，在另一个终端执行）：

```bash
python -m pip install -r requirements-browser.txt
python -m playwright install chromium
python scripts/check_browser.py
```

该脚本拦截模型请求，验证多轮发送、思考、错误重试、历史恢复、导出及手机布局，不调用真实 DeepSeek。截图写入 `/tmp`，适用于当前 Linux 环境。

也可以在 VS Code 左侧“测试”面板运行，或者使用“终端 → 运行任务 → 运行全部接口测试”。`pyproject.toml` 禁用第三方 pytest 插件自动加载，以免当前电脑上的 ROS 等其他项目干扰测试。

第一次打断点建议选 `app/api/chat.py` 的 `settings = request.app.state.settings`。按 F5 后在网页发送消息，观察 `body.messages`，再用 F11 进入服务层。详细操作见 [学习指南](docs/学习指南.md)。

## 配置项

| 变量 | 作用 | 默认值 |
| --- | --- | --- |
| `DEEPSEEK_API_KEY` | DeepSeek 密钥，必填 | 空，页面仍可打开，聊天返回配置提示 |
| `DEEPSEEK_BASE_URL` | 模型服务地址，不包含 `/chat/completions` | `https://api.deepseek.com` |
| `DEEPSEEK_MODEL` | 服务端使用的模型名称 | `deepseek-flash` |
| `DEEPSEEK_PROXY` | 可选 HTTP 代理，仅影响模型请求 | 空，直接连接 |
| `SYSTEM_PROMPT` | 助手身份、风格与行为要求 | 中文学习助手 |

系统环境变量会覆盖 `.env`。模型及接口格式按照 [DeepSeek 官方文档](https://api-docs.deepseek.com/) 实现，模型名称可能调整，届时修改配置即可。深度思考使用 `thinking.type` 参数；切换到其他兼容服务时，需要自行确认它是否支持该参数。

后端显式关闭系统代理变量的自动读取。如果电脑必须通过代理联网，在 `.env` 中配置 `DEEPSEEK_PROXY=http://127.0.0.1:你的HTTP代理端口`。

## 常见问题

**网页提示“等待配置密钥”**：填写 `.env` 后重启服务。仅刷新网页不会让后端重新读取文件。

**401 / 402 / 429**：分别检查密钥、DeepSeek 余额、请求频率；页面会显示对应提示。

**超时或连接失败**：确认网络可访问 DeepSeek，检查地址是否重复写了 `/chat/completions`；如需代理则配置 `DEEPSEEK_PROXY`。

**网页没有交互**：不要双击 `index.html` 或使用 Live Server 打开，前端需要和 FastAPI 使用同一个地址。打开 `http://127.0.0.1:8000` 并在浏览器 F12 控制台排查错误。

**断点不生效 / 找不到包**：确认 VS Code 选中了当前项目的 `.venv` 解释器，并已安装开发依赖及推荐扩展。

**聊天很长后无法发送**：单条最多 20,000 字符，历史最多 100 条、合计 100,000 字符；超过后可导出当前记录并新建对话。这里没有悄悄截断上下文。

**清理浏览器后历史消失**：对话保存在当前浏览器当前站点，不在服务器；`localhost` 和 `127.0.0.1` 也是不同站点，请固定使用一个地址。

## 当前边界

这是一套可实际接入 DeepSeek 使用的个人学习项目。没有登录及用户隔离，默认只监听 `127.0.0.1`。如果未来部署到公网，需要根据使用范围补充访问控制、速率限制及部署配置。浏览器导出的内容包含消息文本和未完成提示，不包含 API 密钥，也不包含折叠的思考过程。

Markdown 目前支持标题、段落、列表、引用、粗体、链接、代码，暂不支持完整 CommonMark、表格、数学公式或语法高亮。后续扩展点和练习见学习文档。
