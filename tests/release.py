"""Release checks with synthetic data and a real service-worker upgrade."""
import argparse
import io
import json
import os
import shutil
import subprocess
import tarfile
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from time import perf_counter

from playwright.sync_api import expect, sync_playwright

from browser import close, field, go, plan_label, state, submit

ROOT = Path(__file__).resolve().parents[1]
STATIC = (
    "index.html", "style.css", "app.mjs", "core.mjs", "ui.mjs", "views.mjs",
    "forms.mjs", "paper.mjs", "paper-ui.mjs", "demo.mjs",
    "manifest.webmanifest", "sw.js", "assets", "templates", "study-plan.mjs", "study-plan-ui.mjs",
)
KEY = "kagejitsu:state:v1"


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


def put_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    return path


def backup_bytes(page):
    return page.evaluate("(key) => localStorage.getItem(key)", KEY)


def exercise_run(round_number):
    return {
        "round": round_number,
        "additive": True,
        "sections": [
            {
                "number": str(major + 1), "points": 7, "field": f"架空分野{major + 1}",
                "references": [{"bookId": "load-book-1", "sectionId": f"c1-s{major % 4 + 1}"}],
                "questions": [
                    {
                        "number": f"問{minor + 1}", "points": 1,
                        "unit": f"検証用単元{major + 1}-{minor % 3 + 1}",
                        "answerNumbers": [str(major * 7 + minor + 1)],
                        "grading": {"kind": "fixed"},
                    }
                    for minor in range(7)
                ],
            }
            for major in range(5)
        ],
    }


def material(id_, title, category, rounds):
    return {
        "id": id_, "title": title, "publisher": "架空出版社", "year": 2026,
        "subject": "物理", "type": category, "mode": "common",
        "source": {"description": "公開前の容量・動作確認用に生成", "status": "fictional"},
        "runs": [exercise_run(round_number) for round_number in rounds],
    }


def mixed_past(i):
    result = material(f"load-past-{i:03}", f"架空の過去問 {i:03}",
                      "共通テスト追試験" if i % 8 == 0 else "共通テスト過去問", [1])
    result["curriculum"] = ("new", "old", "unknown")[i % 3]
    run = result["runs"][0]
    if i % 5 == 0:
        for section in run["sections"]:
            for key in ("questions", "field", "references"):
                del section[key]
        run.pop("additive")
    elif i % 5 == 1:
        for section in run["sections"]:
            for key in ("points", "unit"):
                del section["questions"][0][key]
            section.pop("references")
    elif i % 5 == 2:
        run["choiceGroups"] = [{"count": 2, "sections": ["3", "4", "5"]}]
        for index, kind in enumerate(("unordered", "allCorrect", "partial", "unknown")):
            run["sections"][0]["questions"][index]["grading"] = {"kind": kind}
    elif i % 5 == 3:
        run["source"] = {"status":"unverified","description":"架空の未確認ケース"}
    return result


def batch(templates):
    return {"kind": "practice-templates", "version": 1, "templates": templates}


def outline_batch():
    return {
        "kind": "reference-books", "version": 1,
        "books": [
            {
                "id": f"load-book-{book}", "title": f"架空の参考書 {book}",
                "subject": "物理", "edition": "負荷試験用",
                "chapters": [
                    {
                        "title": f"架空の第{chapter}章",
                        "sections": [
                            {
                                "id": f"c{chapter}-s{section}", "title": f"架空の第{section}節",
                                "pages": {"from": chapter * 10 + section, "to": chapter * 10 + section + 1},
                                "problems": [{"from": section * 10, "to": section * 10 + 9}],
                            }
                            for section in range(1, 33 if book == 17 else 38)
                        ],
                    }
                    for chapter in range(1, 2)
                ],
            }
            for book in range(1, 18)
        ],
    }


def elapsed(label, action):
    started = perf_counter()
    result = action()
    print(f"{label}: {perf_counter() - started:.2f} s")
    return result


def import_file(page, button, path):
    management=page.get_by_text("テンプレートの管理",exact=True)
    control=page.get_by_role("button",name=button,exact=True)
    if button.startswith("演習テンプレート") and management.count() and not control.is_visible():
        management.click()
    control.click()
    dialog = page.locator("dialog")
    dialog.get_by_label("JSONファイル").set_input_files(path)
    return dialog


def restore(page, path):
    page.locator("#topbar").get_by_role("button",name="設定").click()
    page.locator("dialog").get_by_role("button",name="JSONを復元").click()
    dialog = page.locator("dialog")
    dialog.get_by_label("JSONファイル").set_input_files(path)
    page.once("dialog", lambda prompt: prompt.accept())
    submit(dialog, "内容を確認して復元")
    return dialog


def wait_worker(page):
    page.wait_for_function("navigator.serviceWorker.controller !== null", polling=100)


def verify_update(page, site, previous, url):
    old_files = subprocess.check_output(["git","ls-tree","--name-only",previous],cwd=ROOT).decode().splitlines()
    modules = ("focus.mjs","focus-ui.mjs","adaptive.mjs","timing.mjs","study-material.mjs","exam-labels.mjs","section-progress.mjs","section-ui.mjs","strategy.mjs","strategy-ui.mjs")
    sources = subprocess.check_output(["git","archive",previous,
                                      *(name for name in (*STATIC,*modules) if name in old_files)],cwd=ROOT)
    with tarfile.open(fileobj=io.BytesIO(sources)) as archive:
        archive.extractall(site, filter="data")
    if "focus.mjs" in old_files:
        page.clock.set_fixed_time("2026-12-11T12:00:00Z")
    page.goto(url)
    wait_worker(page)
    go(page, "practice")
    dialog = import_file(page, "演習テンプレートJSONを読み込む", site / "templates/practice-templates.json")
    submit(dialog, "読み込む")
    expect(dialog.get_by_label("教材・試験回",exact=True)).to_be_visible()
    submit(dialog, "入力へ")
    dialog.get_by_role("button",name="丸つけ後の詳細を表示").click()
    dialog.locator('[name="missed"][value="0:0"]').check()
    field(dialog, "manual", 0)
    submit(dialog)
    expect(dialog).not_to_be_visible()
    if "focus.mjs" in old_files:
        go(page,"review")
        page.get_by_role("button",name="学習計画を追加").click()
        field(dialog,"title","架空の更新前課題")
        field(dialog,"minutes",10)
        submit(dialog)
        go(page,"home")
        page.locator("#next-action").get_by_role("button",name="学習開始").click()
        dialog.get_by_role("button",name="時間を計測").click()
        close(dialog)
        go(page,"practice")
    old = state(page)
    raw = backup_bytes(page)
    assert old["version"] == 3 and old["practices"][-1]["score"] == 0
    assert old["practices"][-1]["paper"]["missed"] == ["0:0"]
    assert len(old["reviews"]) == 1
    page.evaluate("caches.open('release-unrelated')")
    old_caches = set(page.evaluate("caches.keys()"))

    for path in (*STATIC,*modules):
        if (ROOT / path).is_dir():
            shutil.copytree(ROOT / path, site / path, dirs_exist_ok=True)
        else:
            shutil.copy2(ROOT / path, site / path)
    page.evaluate("navigator.serviceWorker.ready.then(registration => registration.update())")
    with page.expect_navigation():
        page.get_by_role("button", name="更新を適用", exact=True).click()
    wait_worker(page)
    assert backup_bytes(page) == raw
    caches = set(page.evaluate("caches.keys()"))
    assert "release-unrelated" in caches
    old_shell = {key for key in old_caches if key.startswith("kagejitsu-shell:")}
    assert len(old_shell)==1 and old_caches - caches == old_shell
    assert caches - old_caches == {"kagejitsu-shell:v1.7.5"}
    assert len(caches - old_caches) == 1
    page.get_by_role("button", name="編集", exact=True).click()
    expect(dialog.locator('[name="missed"][value="0:0"]')).to_be_checked()
    expect(dialog.locator('[name="manual"]')).to_have_value("0")
    submit(dialog)
    expect(dialog).not_to_be_visible()
    new = state(page)
    assert new["version"] == 3 and new["reviews"] == old["reviews"]
    assert new["practices"] == old["practices"]
    if "focus.mjs" in old_files:
        assert new["timer"]["planId"] == new["plans"][0]["id"] == old["timer"]["planId"]
        go(page,"home")
        page.locator("#next-action").get_by_role("button",name="学習を再開").click()
        expect(dialog.locator("#focus-clock")).to_be_visible()
        field(dialog,"focusMinutes",5)
        submit(dialog,"この課題を完了")
        close(dialog)
        assert len(state(page)["sessions"])==1 and not state(page)["timer"]
        expect(page.locator("#next-action")).to_contain_text("本日の計画完了")
        page.clock.set_fixed_time("2026-12-12T12:00:00Z")
        page.reload()
        expect(page.locator("#next-action")).not_to_contain_text("本日の計画完了")
    print(f"PASS service-worker update: {previous} to v1.7.5, byte-identical storage until write, old v3 records preserved")



def verify_template_update(page, temp):
    dialog=page.locator("dialog")
    go(page,"review")
    page.get_by_role("button",name="自動計画を作成・見直す").click()
    submit(dialog,"この計画を反映")
    expect(dialog).not_to_be_visible()
    before=state(page)
    scheduled=next(p for p in before["plans"] if p.get("auto",{}).get("run",{}).get("round")==2)
    template=before["practiceTemplates"][0]
    template["runs"]=template["runs"][:1]
    template["runs"][0]["sections"][0]["points"]=15
    template["runs"][0]["sections"][0]["questions"][0]["unit"]="更新後の架空単元"
    path=put_json(temp / "revision.json",batch([template]))
    go(page,"practice")
    dialog=import_file(page,"演習テンプレートJSONを読み込む",path)
    page.once("dialog",lambda prompt:prompt.accept())
    submit(dialog,"読み込む")
    expect(dialog.get_by_label("教材・試験回",exact=True)).to_be_visible()
    assert dialog.get_by_label("教材・試験回",exact=True).locator("option").count()==3
    close(dialog)
    after=state(page)
    assert len(after["practiceTemplates"])==1
    for key in ["practices","reviews","plans"]:
        assert after[key]==before[key]
    go(page,"review")
    row=page.locator(".row").filter(has=page.get_by_role("heading",name=plan_label(page,scheduled),exact=True))
    if not row.is_visible():
        page.locator("summary").get_by_text("今後の学習計画",exact=False).click()
    row.get_by_role("button",name="この回を記録").click()
    dialog.get_by_text("正式名称・教材情報").click()
    expect(dialog.get_by_text("最新の登録内容",exact=False)).to_be_visible()
    close(dialog)
    go(page,"practice")
    page.get_by_role("button",name="編集",exact=True).click()
    dialog.get_by_text("正式名称・教材情報").click()
    expect(dialog.get_by_text("記録時の試験回",exact=False)).to_be_visible()
    assert "更新後の架空単元" not in dialog.inner_html()
    close(dialog)
    print("PASS partial re-import preserves unlisted scheduled rounds, records, errors and review history")


def populate_history(page, path):
    synthetic = page.evaluate("""async key => {
        const {paperSnapshot, paperResult, selectedErrors, activeSectionIndices} = await import('./paper.mjs');
        const state = JSON.parse(localStorage.getItem(key));
        const base = state.practices[0];
        let n = 0;
        for (const template of state.practiceTemplates.filter(t => t.id.startsWith('load-'))) {
          for (const run of template.runs) {
            const paper = {...paperSnapshot(template,run), selected:run.choiceGroups?.flatMap(g=>g.sections.slice(0,g.count))??[], scores:run.sections.map(() => null),
              missed:[], confirmed:true, manualScore:null};
            paper.missed=activeSectionIndices(paper).map(i=>i+':0');
            const {score,max} = paperResult(paper);
            const id = 'release-record-'+(++n);
            state.practices.push({...base,id,paper,score,max,created:base.created+n,
              title:template.title+' 第'+run.round+'回',attempt:n%2?'first':'redo'});
            for (const error of selectedErrors(paper)) {
              state.reviews.push({...state.reviews[0],id:id+'-'+error.key,practiceId:id,paperKey:error.key,
                title:template.title,number:error.number,unit:error.unit});
            }
          }
        }
        return state;
    }""", KEY)
    assert len(synthetic["practices"]) == 94 and len(synthetic["reviews"]) == 451
    dialog = restore(page, put_json(path, synthetic))
    expect(dialog).not_to_be_visible()
    assert state(page) == synthetic


def verify_large(page, browser, device, url, temp):
    cdp = page.context.new_cdp_session(page)
    cdp.send("Emulation.setCPUThrottlingRate", {"rate": 4})
    material_button = "演習テンプレートJSONを読み込む"
    past = [mixed_past(i) for i in range(1, 76)]
    mock = [material(f"load-mock-{i}", f"架空の予想問題集 {i}", "予想問題集", range(1, 7)) for i in range(1, 4)]
    good = put_json(temp / "large.json", batch(past + mock))
    refs = put_json(temp / "refs.json", outline_batch())
    subprocess.run(["node", "scripts/validate-textbooks.mjs", str(good), str(refs)],cwd=ROOT,check=True)

    dialog = import_file(page, material_button, good)

    def install_templates():
        submit(dialog, "読み込む")
        expect(dialog.get_by_label("教材・試験回",exact=True)).to_be_visible(timeout=15000)

    elapsed("Import 75 past rounds + 18 mock rounds", install_templates)
    assert len(state(page)["practiceTemplates"]) == 79  # Includes the original sample material.
    assert dialog.get_by_label("教材・試験回",exact=True).locator("option").count() == 96
    close(dialog)

    go(page, "library")
    dialog = import_file(page, "参考書の目次JSONを読み込む", refs)
    submit(dialog, "読み込む")
    expect(dialog).not_to_be_visible()
    books=state(page)["books"]
    assert len(books) == 17
    assert sum(len(chapter["sections"]) for book in books for chapter in book["outline"]["chapters"]) == 624
    page.locator("#books .row").filter(has=page.get_by_role("heading",name="架空の参考書 17",exact=True)).get_by_role("button",name="目次").click()
    expect(dialog).to_contain_text("記録した節 0 / 32")
    dialog.get_by_role("button",name="架空の第32節",exact=True).click()
    dialog.get_by_role("button",name="学習済",exact=True).click()
    assert state(page)["sectionProgress"][0]["sectionId"]=="c1-s32"
    close(dialog)
    elapsed("Restore 94 attempts and 451 review candidates", lambda: populate_history(page,temp / "history.json"))
    stored = backup_bytes(page)
    utf8_bytes = len(stored.encode("utf-8"))
    code_units = len(stored.encode("utf-16-le")) // 2
    print(f"Stored UTF-8 bytes: {utf8_bytes}; UTF-16 code units: {code_units}")

    def open_last_run():
        go(page, "practice")
        page.get_by_role("button",name="テンプレートから記録").click()
        dialog.get_by_label("教材・試験回を検索").fill("過去問 ０７５")
        expect(dialog.get_by_label("教材・試験回",exact=True).locator("option")).to_have_count(1)
        submit(dialog, "入力へ")
        expect(dialog.get_by_role("heading",level=2)).to_contain_text("-済")
        dialog.get_by_text("正式名称・教材情報",exact=True).click()
        expect(dialog.get_by_text("架空の過去問 075 第1回",exact=True)).to_be_visible()

    elapsed("Find a round and open spoiler-free input", open_last_run)
    elapsed("Reveal 5 major-only fields", lambda: dialog.get_by_role("button",name="丸つけ後の詳細を表示").click())
    assert dialog.locator('[name="missed"]').count() == 5
    assert page.evaluate("document.documentElement.scrollWidth === window.innerWidth")
    assert dialog.evaluate("node => node.scrollWidth <= node.clientWidth + 1")
    close(dialog)
    elapsed("Render analytics for 94 attempts", lambda: go(page,"analytics"))
    page.get_by_text("大問・小問別の分析",exact=True).click()
    expect(page.get_by_role("heading",name="紙の演習の単元別集計")).to_be_visible()
    elapsed("Render review for 451 candidates", lambda: go(page,"review"))
    assert page.locator("#main .row").count() >= 451

    cdp.send("Emulation.setCPUThrottlingRate", {"rate": 1})
    page.locator("#topbar").get_by_role("button",name="設定").click()
    exported = temp / "export.json"
    with page.expect_download() as info:
        page.locator("dialog").get_by_role("button",name="JSONを保存").click()
    info.value.save_as(exported)
    assert json.loads(exported.read_text(encoding="utf-8")) == json.loads(stored)
    print(f"Exported JSON: {exported.stat().st_size} bytes")
    close(dialog)

    go(page, "practice")
    broken = temp / "bad-syntax.json"
    broken.write_text('{"kind"',encoding="utf-8")
    dialog = import_file(page, material_button, broken)
    submit(dialog, "読み込む")
    expect(dialog.get_by_role("alert")).to_contain_text("JSONを読み取れませんでした")
    assert backup_bytes(page) == stored
    close(dialog)

    reserve = page.evaluate("""() => {
        let low = 0, high = 12 * 1024 ** 2;
        while (high - low > 128) {
          const n = Math.floor((high + low) / 2);
          try { localStorage.setItem('release-reserve', 'x'.repeat(n)); low = n; }
          catch (error) {
            if (error.name !== 'QuotaExceededError') throw error;
            high = n;
          }
        }
        return low;
    }""")
    assert 0 < reserve < 12 * 1024**2 - 128
    print(f"Additional ASCII code units before Chromium quota: {reserve} (within 128)")
    extra = material("release-quota", "架空の容量試験", "模擬試験", [1])
    dialog = import_file(page, material_button, put_json(temp / "quota.json", batch([extra])))
    submit(dialog, "読み込む")
    expect(dialog.get_by_role("alert")).to_contain_text("保存容量を超えました")
    assert backup_bytes(page) == stored
    close(dialog)

    oversized = json.loads(stored)
    oversized["practiceTemplates"].append(extra)
    dialog = restore(page, put_json(temp / "quota-backup.json", oversized))
    expect(dialog.get_by_role("alert")).to_contain_text("保存容量を超えました")
    assert backup_bytes(page) == stored
    close(dialog)
    page.reload()
    expect(page.get_by_role("heading",name="演習履歴")).to_be_visible()
    assert backup_bytes(page) == stored
    page.evaluate("localStorage.removeItem('release-reserve')")
    print("PASS real QuotaExceededError: failed import and restore preserved the existing value byte-for-byte")

    fresh = browser.new_context(**device)
    restored_page = fresh.new_page()
    restored_page.clock.set_fixed_time("2026-12-12T12:00:00Z")
    restored_page.goto(url)
    wait_worker(restored_page)
    dialog = restore(restored_page,exported)
    expect(dialog).not_to_be_visible()
    assert state(restored_page) == json.loads(stored)
    restored_page.context.set_offline(True)
    restored_page.reload()
    go(restored_page,"practice")
    restored_page.get_by_role("button",name="テンプレートから記録").click()
    dialog.get_by_label("教材・試験回",exact=True).select_option("load-past-075:1")
    submit(dialog,"入力へ")
    field(dialog,"manual",0)
    submit(dialog)
    expect(dialog).not_to_be_visible()
    records = state(restored_page)["practices"]
    assert len(records) == 95 and records[-1]["score"] == 0
    go(restored_page,"review")
    restored_page.get_by_role("button",name="自動計画を作成・見直す").click()
    expect(dialog.get_by_role("heading",name="今日から7日後までの学習計画")).to_be_visible()
    submit(dialog,"この計画を反映")
    assert any(p.get("auto") for p in state(restored_page)["plans"])
    go(restored_page,"home")
    restored_page.locator("#next-action").get_by_role("button",name="学習開始").click()
    expect(dialog.get_by_role("heading",name="学習中")).to_be_visible()
    print("PASS restored backup, offline zero-point record, planning and focus start with 96 registered rounds and 624 reference sections")
    fresh.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--previous", default="b397626", help="v1.7.4 Git revision for the service-worker check")
    parser.add_argument("--upgrade-only",action="store_true",help="Only check the upgrade and existing data")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as directory, sync_playwright() as playwright:
        temp = Path(directory)
        site = temp / "kagejitsu"
        site.mkdir()
        handler = partial(QuietHandler,directory=temp)
        with ThreadingHTTPServer(("127.0.0.1",0),handler) as server:
            threading.Thread(target=server.serve_forever,daemon=True).start()
            url = f"http://127.0.0.1:{server.server_port}/kagejitsu/"
            browser = playwright.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN","/usr/bin/chromium"))
            device = playwright.devices["iPhone 13"]
            page = browser.new_context(**device).new_page()
            page.set_default_timeout(15000)
            page.clock.set_fixed_time("2026-12-12T12:00:00Z")
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            try:
                verify_update(page,site,args.previous,url)
                if not args.upgrade_only:
                    verify_template_update(page,temp)
                    verify_large(page,browser,device,url,temp)
                assert not errors, errors
            finally:
                browser.close()
                server.shutdown()


if __name__ == "__main__":
    main()
