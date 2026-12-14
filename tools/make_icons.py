"""Renders the PNG app icons from public/icons/icon.svg using a headless browser (Playwright)."""
import asyncio
from pathlib import Path

from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
SVG = (ROOT / "public/icons/icon.svg").read_text(encoding="utf-8")


async def main() -> None:
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chrome")
        page = await browser.new_page()
        for size, name, pad in [(192, "icon-192.png", 0), (512, "icon-512.png", 0), (512, "icon-maskable-512.png", 0.12)]:
            inner = int(size * (1 - 2 * pad))
            html = f"""<html><body style="margin:0;background:#17110d;width:{size}px;height:{size}px;display:flex;align-items:center;justify-content:center">
            <div style="width:{inner}px;height:{inner}px">{SVG.replace('<svg ', f'<svg width="{inner}" height="{inner}" ')}</div></body></html>"""
            await page.set_viewport_size({"width": size, "height": size})
            await page.set_content(html)
            await page.screenshot(path=str(ROOT / "public/icons" / name), omit_background=False)
            print("wrote", name)
        await browser.close()


asyncio.run(main())
