"""真实浏览器交互检查；模拟模型响应，不会使用真实密钥或调用 DeepSeek。

先启动 FastAPI，再运行 python scripts/check_browser.py。
可选参数 --url http://127.0.0.1:8001 用于其他端口。
安装：pip install -r requirements-browser.txt && python -m playwright install chromium
"""
import argparse
import json

from playwright.sync_api import sync_playwright, expect


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://127.0.0.1:8000")
    args = parser.parse_args()
    requests = []
    fail_next = [False]

    def mock_chat(route):
        requests.append(route.request.post_data_json)
        if fail_next[0]:
            fail_next[0] = False
            route.fulfill(status=503, json={"detail": "测试：服务暂时不可用"})
            return
        chunks = [
            {"type": "reasoning", "text": "先理解需求。"},
            {"type": "content", "text": "## 学习回答\n\n这是**测试回答**。\n\n```python\nprint('你好')\n```\n"},
            {"type": "content", "text": '<script>window.injected=true</script>\n\n[危险链接](javascript:alert(1))'},
            {"type": "done"},
        ]
        body = "".join("data: " + json.dumps(c, ensure_ascii=False) + "\n\n" for c in chunks)
        route.fulfill(content_type="text/event-stream", body=body)

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, channel="chromium")
        context = browser.new_context(viewport={"width": 1440, "height": 1000})
        page = context.new_page()
        # 禁用过渡动画，避免截图刚好拍在渐入或侧栏滑动的中间帧。
        page.emulate_media(reduced_motion="reduce")
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        # 拦截接口保证测试不会花费模型额度。页面、样式和 JS 来自真实 FastAPI。
        page.route("**/api/config", lambda route: route.fulfill(json={
            "name": "大蚊子学agent", "model": "deepseek-flash", "configured": True,
        }))
        page.route("**/api/chat", mock_chat)
        page.goto(args.url)
        expect(page.locator("#connection")).to_have_text("服务已就绪")
        expect(page.locator("#welcome")).to_be_visible()
        # 快捷问题只填入输入框，不自动发送。
        page.locator(".suggestion").first.click()
        assert "Agent" in page.locator("#prompt").input_value()
        page.locator("#prompt").fill("解释 FastAPI")
        page.locator("#thinking-button").click()
        page.locator("#send-button").click()
        expect(page.locator(".message-tools")).to_be_visible()
        expect(page.locator(".message-content pre")).to_contain_text("print('你好')")
        assert requests[-1]["thinking"] is True
        assert page.locator(".message-content script").count() == 0
        assert page.locator('a[href^="javascript:"]').count() == 0
        assert page.evaluate("window.injected") is None
        page.locator(".reasoning summary").click()
        expect(page.locator(".reasoning pre")).to_have_text("先理解需求。")
        # 多轮请求应包含一对历史问答和新问题。
        page.locator("#prompt").fill("再举一个例子")
        page.locator("#prompt").press("Enter")
        expect(page.locator(".message-tools")).to_have_count(2)
        expect(page.locator(".message-tools").last).to_be_visible()
        assert len(requests[-1]["messages"]) == 3
        # 故障后的“重新生成”替换失败回答，不能重复追加用户问题。
        fail_next[0] = True
        page.locator("#prompt").fill("测试错误恢复")
        page.locator("#send-button").click()
        expect(page.locator(".retry")).to_be_visible()
        expect(page.locator(".message-error").last).to_contain_text("测试：")
        page.locator(".retry").click()
        expect(page.locator(".retry")).to_have_count(0)
        expect(page.locator(".message-tools").last).to_be_visible()
        assert page.locator(".message.user").count() == 3
        assert len(requests[-1]["messages"]) == 5
        # 刷新保留历史、导出文件、主题切换。
        page.reload()
        expect(page.locator(".message.user")).to_have_count(3)
        with page.expect_download() as download:
            page.locator("#export-button").click()
        assert download.value.suggested_filename.endswith(".md")
        page.locator("#theme-button").click()
        assert page.locator("html").get_attribute("data-theme") == "dark"
        page.locator("#theme-button").click()
        page.locator("#new-chat").click()
        expect(page.locator("#welcome")).to_be_visible()
        page.locator("#search").fill("不存在的关键词")
        expect(page.locator("#history")).to_contain_text("没有找到相关对话")
        page.locator("#search").fill("")
        page.screenshot(path="/tmp/dawenzi-desktop.png", full_page=True)
        # 移动端检查页面无水平溢出、侧栏和设置对话框可操作。
        page.set_viewport_size({"width": 390, "height": 844})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.locator("#menu-button").click()
        expect(page.locator("#sidebar")).to_have_class("sidebar open")
        page.locator("#settings-button").click()
        expect(page.locator("#settings-dialog")).to_be_visible()
        page.locator("#close-settings").click()
        page.locator("#backdrop").click(position={"x": 350, "y": 200})
        page.screenshot(path="/tmp/dawenzi-mobile.png", full_page=True)
        assert not errors, errors
        browser.close()
        print("浏览器检查通过：多轮对话、思考、错误重试、存储、导出、主题、移动端、输出隔离。")
        print("截图：/tmp/dawenzi-desktop.png 和 /tmp/dawenzi-mobile.png")


if __name__ == "__main__":
    main()
