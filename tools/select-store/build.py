#!/usr/bin/env python3
"""產生 77select 新版前台的兩份首頁：
- 77-waxing-site/shop/index.html（相對路徑）
- 77select/index.html（<base href> 指向 77-waxing-site/shop/）
用法：python3 tools/select-store/build.py [77select 專案路徑]
"""
import pathlib, sys

VERSION = "20261201-store2"
here = pathlib.Path(__file__).resolve().parent
site = here.parent.parent
template = (here / "page.template.txt").read_text(encoding="utf-8")
quiz = (here / "quiz.html").read_text(encoding="utf-8").rstrip("\n")
page = template.replace("<!--QUIZ-->", quiz).replace("__V__", VERSION)

(site / "shop" / "index.html").write_text(page.replace("<!--BASE-->\n", ""), encoding="utf-8")
other = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else site.parent / "77select"
if other.exists():
    (other / "index.html").write_text(
        page.replace("<!--BASE-->", '<base href="https://5j1u35k6.github.io/77-waxing-site/shop/">'),
        encoding="utf-8",
    )
print("built", VERSION)
