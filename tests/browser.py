"""End-to-end tests against a running server. See README.md for commands."""
import json
import os
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

BASE = os.environ.get("KAGEJITSU_URL", "http://127.0.0.1:8765/kagejitsu/")
KEY = "kagejitsu:state:v1"


def go(page, route):
    nav = page.locator(f'nav:visible [href="#{route}"]')
    nav.click()
    expect(nav).to_have_attribute('aria-current', 'page')


def field(dialog, name, value):
    dialog.locator(f'[name="{name}"]').fill(str(value))


def submit(dialog, label="保存"):
    dialog.get_by_role("button", name=label, exact=True).click()


def state(page):
    return page.evaluate(f"JSON.parse(localStorage.getItem('{KEY}'))")


def close(dialog):
    dialog.get_by_role("button", name="閉じる").click()


def verify_desktop(page, temp):
    page.goto(BASE)
    expect(page.get_by_role("heading", name="陰の実力を解き放て！")).to_be_visible()
    page.evaluate("navigator.serviceWorker.ready")

    dialog = page.locator("dialog")
    page.get_by_role("button", name="演習を記録").click()
    field(dialog, "subject", "物理")
    field(dialog, "title", "テスト演習")
    field(dialog, "score", 101)
    submit(dialog)
    expect(dialog.get_by_role("alert")).to_contain_text("得点を満点以下")
    assert state(page) is None
    field(dialog, "score", 0)
    dialog.get_by_text("年度・単元・誤答など").click()
    field(dialog, "wrong", "2-3")
    field(dialog, "unit", "力学")
    submit(dialog)
    expect(dialog).not_to_be_visible()
    assert state(page)["practices"][0]["score"] == 0
    assert len(state(page)["reviews"]) == 2

    page.reload()
    expect(page.get_by_text("テスト演習", exact=True).first).to_be_visible()
    go(page, "practice")
    page.get_by_role("button", name="編集", exact=True).click()
    field(dialog, "score", 72)
    dialog.get_by_text("年度・単元・誤答など").click()
    dialog.get_by_label("試行").select_option("redo")
    field(dialog, "note", '<img src=x onerror="window.injected=1">')
    submit(dialog)
    expect(page.locator(".row small").filter(has_text="解き直し")).to_be_visible()
    assert state(page)["practices"][0]["attempt"] == "redo"

    go(page, "library")
    page.get_by_role("button", name="教材を登録").click()
    field(dialog, "title", "検証用参考書")
    field(dialog, "subject", "物理")
    field(dialog, "unit", "力学")
    field(dialog, "numbers", "1-3")
    submit(dialog)
    page.get_by_role("button", name="問題・進捗").click()
    dialog.get_by_role("button", name="1を×で記録").click()
    expect(dialog.get_by_text("1 · ×")).to_be_visible()
    dialog.get_by_role("button", name="×・△のみ").click()
    expect(dialog.get_by_text("3 · 未演習")).to_have_count(0)
    close(dialog)

    go(page, "review")
    expect(page.get_by_role("heading", name="今後の復習")).to_be_visible()
    page.get_by_role("button", name="学習計画を追加").click()
    field(dialog, "title", "力学の復習")
    submit(dialog)
    page.get_by_role("button", name="完了", exact=True).click()
    assert state(page)["plans"][0]["done"] is True

    go(page, "analytics")
    page.get_by_role("button", name="目標得点率").click()
    field(dialog, "common", "物理｜80")
    submit(dialog)
    expect(page.get_by_text("あと 8 ポイント", exact=False)).to_be_visible()
    page.get_by_role("button", name="ChatGPT用レポート").click()
    dialog.get_by_label("レポート", exact=True).select_option("4")
    dialog.get_by_label("長さ").select_option("long")
    assert "72/100" in dialog.locator("#report-result").input_value()
    assert page.evaluate("window.injected") is None
    close(dialog)

    page.locator("#topbar").get_by_role("button", name="設定").click()
    dialog.get_by_label("表示テーマ").select_option("dark")
    submit(dialog, "設定を保存")
    expect(page.locator("html")).to_have_attribute("data-theme", "dark")
    page.locator("#topbar").get_by_role("button", name="設定").click()
    with page.expect_download() as event:
        dialog.get_by_role("button", name="JSONを保存").click()
    backup = temp / "backup.json"
    event.value.save_as(backup)
    assert json.loads(backup.read_text())["practices"][0]["score"] == 72
    close(dialog)

    go(page, "practice")
    page.once("dialog", lambda d: d.accept())
    page.get_by_role("button", name="削除", exact=True).click()
    assert state(page)["practices"] == []

    def restore(file, valid):
        page.locator("#topbar").get_by_role("button", name="設定").click()
        dialog.get_by_role("button", name="JSONを復元").click()
        dialog.get_by_label("JSONファイル").set_input_files(file)
        if valid:
            page.once("dialog", lambda d: d.accept())
        submit(dialog, "内容を確認して復元")

    bad = temp / "invalid.json"
    bad.write_text('{"version":1,"practices":[]}')
    restore(bad, False)
    expect(dialog.get_by_role("alert")).to_be_visible()
    assert state(page)["practices"] == []
    close(dialog)
    restore(backup, True)
    expect(dialog).not_to_be_visible()
    assert state(page)["practices"][0]["score"] == 72

    page.get_by_role("button", name="自動採点").click()
    submit(dialog, "解答を入力")
    field(dialog, "q0", "２")
    field(dialog, "q1", "3,1")
    field(dialog, "q2", "0.50")
    submit(dialog, "採点する")
    expect(dialog.locator(".metric")).to_have_text("15 / 15 点")
    submit(dialog, "試験選択へ")
    assert len(state(page)["practices"]) == 1
    close(dialog)

    page.get_by_role("button", name="試験タイマー").click()
    field(dialog, "minutes", 1)
    submit(dialog, "開始")
    expect(dialog.locator("#timer-value")).to_have_text("00:01:00")
    page.evaluate("""() => {
        const key = 'kagejitsu:state:v1';
        const state = JSON.parse(localStorage.getItem(key));
        state.timer.started -= 21000;
        localStorage.setItem(key, JSON.stringify(state));
    }""")
    page.reload()
    page.get_by_role("button", name="試験タイマー").click()
    expect(dialog.locator("#timer-value")).to_have_text("00:00:39")
    submit(dialog, "一時停止")
    expect(dialog.get_by_text("一時停止中",exact=False)).to_be_visible()
    submit(dialog, "終了・記録")
    field(dialog, "minutes", 2)
    submit(dialog)
    assert state(page)["timer"] is None
    assert state(page)["sessions"][0]["minutes"] == 2
    close(dialog)

    page.wait_for_function("navigator.serviceWorker.controller !== null")
    page.context.set_offline(True)
    page.reload(wait_until="load")
    expect(page.get_by_text("テスト演習", exact=True)).to_be_visible()
    page.get_by_role("button", name="手動で記録").click()
    field(dialog, "title", "オフライン演習")
    field(dialog, "score", 50)
    submit(dialog)
    assert len(state(page)["practices"]) == 2
    page.context.set_offline(False)

    key = temp / "answer-key.json"
    fixture = json.loads((Path(__file__).parent.parent / "templates" / "answer-key.json").read_text())
    fixture.update(id="browser-test-key", title="ブラウザ採点検証", demo=False)
    key.write_text(json.dumps(fixture), encoding="utf-8")
    page.get_by_role("button", name="自動採点").click()
    dialog.get_by_role("button", name="正答JSONを読み込む").click()
    dialog.get_by_label("JSONファイル").set_input_files(key)
    submit(dialog, "読み込む")
    dialog.locator('[name="key"]').select_option("browser-test-key")
    submit(dialog, "解答を入力")
    dialog.locator('[name="g0"]').select_option("B")
    field(dialog, "q0", 2)
    field(dialog, "q1", 3)
    field(dialog, "q3", 4)
    submit(dialog, "採点する")
    expect(dialog.locator(".metric")).to_have_text("11 / 14 点")
    submit(dialog, "演習に保存")
    expect(dialog).not_to_be_visible()
    assert state(page)["practices"][-1]["score"] == 11
    assert any(r["number"] == "2" and r["history"][-1]["result"] == "△" for r in state(page)["reviews"])

    go(page, "analytics")
    page.get_by_role("button", name="編集", exact=True).click()
    field(dialog, "weights", "物理｜100｜40")
    submit(dialog)
    expect(page.get_by_text("満点不一致", exact=False)).to_be_visible()
    page.get_by_role("button", name="編集", exact=True).click()
    field(dialog, "weights", "物理｜14｜42")
    submit(dialog)
    expect(page.get_by_text("33 / 42", exact=True)).to_be_visible()

    page.locator("#topbar").get_by_role("button", name="設定").click()
    with page.expect_download() as event:
        dialog.get_by_role("button", name="演習CSVを保存").click()
    assert "ブラウザ採点検証" in event.value.path().read_text(encoding="utf-8-sig")
    close(dialog)


def verify_mobile(page):
    page.goto(BASE)
    for route in ("home", "practice", "library", "analytics", "review"):
        go(page, route)
        expect(page.locator("h1")).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth === window.innerWidth"), route
    go(page, "home")
    page.get_by_role("button", name="演習を記録").click()
    expect(page.locator("dialog").get_by_label("得点",exact=True)).to_be_visible()
    assert page.evaluate("document.querySelector('dialog').scrollWidth <= document.querySelector('dialog').clientWidth + 1")
    close(page.locator("dialog"))


with sync_playwright() as playwright, tempfile.TemporaryDirectory() as temp:
    browser = playwright.chromium.launch(
        executable_path=os.environ.get("CHROMIUM_BIN", "/usr/bin/chromium")
    )
    errors = []
    desktop = browser.new_context(viewport={"width":1440,"height":900}).new_page()
    desktop.set_default_timeout(7000)
    desktop.on("pageerror", lambda error: errors.append(str(error)))
    desktop.clock.set_fixed_time("2026-12-10T12:00:00Z")
    verify_desktop(desktop, Path(temp))
    print("PASS desktop: CRUD, validation, persistence, review, report, backup, timer, offline, key import, grading, conversion, CSV")
    mobile = browser.new_context(**playwright.devices["iPhone 13"]).new_page()
    mobile.set_default_timeout(7000)
    mobile.on("pageerror", lambda error: errors.append(str(error)))
    verify_mobile(mobile)
    print("PASS mobile: five routes, viewport and dialog sizing (Chromium emulation)")
    assert not errors, errors
