"""End-to-end tests against a running server. See README.md for commands."""
import json
import os
import re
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


def plan_label(page, plan):
    return page.evaluate("""async ({key,plan})=>{
      const {examLabels,planLabel}=await import('./exam-labels.mjs');
      return planLabel(plan,examLabels(JSON.parse(localStorage.getItem(key))));
    }""",{"key":KEY,"plan":plan})


def optional_practice_button(page, name):
    controls = page.locator('details').filter(has=page.get_by_text("自動採点・タイマー",exact=True))
    if controls.get_attribute("open") is None:
        controls.locator("summary").click()
    controls.get_by_role("button", name=name).click()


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
    expect(page.locator("summary").get_by_text("今後の復習",exact=False)).to_be_visible()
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

    optional_practice_button(page, "自動採点")
    submit(dialog, "演習後の解答を入力")
    field(dialog, "q0", "２")
    field(dialog, "q1", "3,1")
    field(dialog, "q2", "0.50")
    submit(dialog, "採点する")
    expect(dialog.locator(".metric")).to_have_text("15 / 15 点")
    submit(dialog, "試験選択へ")
    assert len(state(page)["practices"]) == 1
    close(dialog)

    optional_practice_button(page, "試験タイマー")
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
    optional_practice_button(page, "試験タイマー")
    expect(dialog.locator("#timer-value")).to_have_text("00:00:39")
    submit(dialog, "一時停止")
    expect(dialog.get_by_text("一時停止中",exact=False)).to_be_visible()
    submit(dialog, "終了・記録")
    field(dialog, "minutes", 2)
    submit(dialog)
    assert state(page)["timer"] is None
    assert state(page)["sessions"][0]["minutes"] == 2
    close(dialog)

    page.wait_for_function("navigator.serviceWorker.controller !== null", polling=100)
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
    optional_practice_button(page, "自動採点")
    dialog.get_by_role("button", name="正答JSONを読み込む").click()
    dialog.get_by_label("JSONファイル").set_input_files(key)
    submit(dialog, "読み込む")
    dialog.locator('[name="key"]').select_option("browser-test-key")
    submit(dialog, "演習後の解答を入力")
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


def verify_paper(page, temp):
    page.clock.set_fixed_time("2026-12-10T12:00:00Z")
    page.goto(BASE)
    dialog = page.locator("dialog")
    fixture_dir = Path(__file__).parent.parent / "templates"
    page.wait_for_function("navigator.serviceWorker.controller !== null", polling=100)
    page.evaluate("""async () => {
        const {defaultState} = await import('./core.mjs');
        const state = defaultState();
        state.version = 1;
        delete state.practiceTemplates;
        state.books.push({id:'legacy',title:'旧版の教材',subject:'物理',edition:'',unit:'',
            pages:'',linked:'',numbers:['1']});
        state.reviews.push({id:'history',bookId:'legacy',practiceId:'',title:'旧版の教材',subject:'物理',
            unit:'',number:'1',mode:'shared',carry:false,step:0,due:'2026-12-12',
            history:[{date:'2026-12-11',result:'×'}]});
        localStorage.setItem('kagejitsu:state:v1',JSON.stringify(state));
    }""")
    page.reload()
    go(page, "library")
    expect(page.get_by_role("heading", name="旧版の教材")).to_be_visible()
    page.get_by_role("button", name="参考書の目次JSONを読み込む").click()
    dialog.get_by_label("JSONファイル").set_input_files(fixture_dir / "reference-books.json")
    submit(dialog, "読み込む")
    expect(dialog).not_to_be_visible()
    assert state(page)["version"] == 3
    assert state(page)["reviews"][0]["history"][0]["result"] == "×"

    go(page, "practice")
    template = json.loads((fixture_dir / "practice-templates.json").read_text())
    template["templates"][0]["runs"][0]["sections"][0]["questions"][0]["correctAnswers"] = ["架空の非表示正答"]
    template["templates"][0]["runs"].append({
        "round":4,"additive":False,"sections":[
            {"number":"1","points":14,"questions":[
                {"number":str(i+1),"answerNumbers":numbers,"points":points,
                 "grading":{"kind":kind,**({"allOrNothing":True} if i==2 else {})},
                 "unit":"架空の単位"+str(i+1)}
                for i,(numbers,points,kind) in enumerate([
                    (["1"],2,"fixed"),(["2","3"],3,"allCorrect"),(["4","5"],3,"unordered"),(["6","7"],4,"partial"),
                    (["8","9"],2,"unordered")
                ])
            ]},
            {"number":"2","points":6,"questions":[
                {"number":"1","points":5,"grading":{"kind":"other"},"unit":"架空の条件付き単位"}
            ]},
        ],
    })
    template["templates"][0]["runs"].append({
        "round":5,"additive":True,"sections":[
            {"number":str(i),"points":25,"questions":[
                {"number":"問1","points":25,"grading":{"kind":"fixed"}}
            ]} for i in range(1,9)
        ],
    })
    # A second material in the same file proves the whole batch is committed together.
    second = dict(template["templates"][0], id="another-fixture", title="架空の別教材",
                  source={"status":"unverified","description":"未確認の架空配点"})
    template["templates"].append(second)
    bad = temp / "bad-template.json"
    bad.write_text(json.dumps({**template,"templates":[*template["templates"],{}]}))
    page.get_by_text("テンプレートの管理",exact=True).click()
    page.get_by_role("button", name="演習テンプレートJSONを読み込む").click()
    dialog.get_by_label("JSONファイル").set_input_files(bad)
    submit(dialog, "読み込む")
    expect(dialog.get_by_role("alert")).to_contain_text("3 件目")
    assert state(page)["practiceTemplates"] == []
    good = temp / "batch.json"
    good.write_text(json.dumps(template))
    dialog.get_by_label("JSONファイル").set_input_files(good)
    submit(dialog, "読み込む")
    expect(dialog.get_by_label("教材・試験回",exact=True)).to_be_visible()
    assert len(state(page)["practiceTemplates"]) == 2

    def select_run(round_number, picker_open=False):
        if not picker_open:
            page.get_by_role("button",name="テンプレートから記録").click()
        dialog.get_by_label("教材・試験回",exact=True).select_option(f"fictional-physics-2026:{round_number}")
        submit(dialog, "入力へ")

    def reveal():
        dialog.get_by_role("button",name="丸つけ後の詳細を表示").click()

    def error(number):
        return dialog.locator(f'[name="missed"][value="{number}"]')

    def result(text):
        expect(dialog.locator("#paper-score")).to_have_text(text)

    def review(text):
        expect(dialog.locator("#paper-review-total")).to_contain_text(text)

    def score_input(name,value,automatic):
        control=dialog.locator(f'[name="{name}"]')
        expect(control).to_have_value(value)
        assert (control.get_attribute("data-auto-score") is not None) == automatic

    def edit_score(name,value):
        control=dialog.locator(f'[name="{name}"]')
        if not control.is_visible():
            if name.startswith("unit-"):
                dialog.locator(f'[data-action="paper-edit-unit"][data-id="{name[5:]}"]').click()
                expect(control).to_be_focused()
            else:
                control.locator("xpath=ancestor::details[1]").locator("summary").click()
        field(dialog,name,value)

    expect(dialog.get_by_label("教材・試験回",exact=True).locator('option[value="fictional-physics-2026:1"]')).to_contain_text("-未")
    select_run(1,picker_open=True)
    safe = dialog.inner_html()
    for spoiler in ["等加速度運動","解答番号","運動方程式","架空の非表示正答"]:
        assert spoiler not in safe
    field(dialog,"manual",0)
    result("")
    submit(dialog)
    assert state(page)["practices"][-1]["score"] == 0
    expect(page.get_by_text("誤答未確認",exact=False)).to_be_visible()

    select_run(2)
    reveal()
    edit_score("section0",0)
    result("")
    submit(dialog)
    assert state(page)["practices"][-1]["score"] is None
    assert state(page)["practices"][-1]["paper"]["scores"] == [0,None]
    page.locator('[data-action="practice"][data-id]').filter(has_text="編集").first.click()
    edit_score("section1",4)
    dialog.get_by_text("合算条件を入力（任意）",exact=True).click()
    dialog.locator('[name="total-sum"]').check()
    score_input("manual","4",True)
    submit(dialog)

    select_run(1)
    reveal()
    assert "架空の非表示正答" not in dialog.inner_html()
    review("20 / 20点")
    review("仮")
    assert "単位全体で0点" not in dialog.inner_text()
    expect(dialog.get_by_text("0点の小問にチェック。部分点は得点をタップして入力。",exact=True)).to_have_count(1)
    expect(dialog.locator('[name="unit-0:0"]')).not_to_be_visible()
    expect(dialog.locator("#paper-review-breakdown ul")).not_to_be_visible()
    dialog.locator("#paper-review-help summary").click()
    expect(dialog.locator("#paper-review-explanation")).to_be_visible()
    dialog.locator("#paper-review-help summary").click()
    error("0:0").check()
    review("16 / 20点")
    review("得点率 80% · 合計失点 4点")
    score_input("manual","",False)
    dialog.locator('[name="confirmed"]').check()
    review("確定")
    score_input("manual","16",True)
    score_input("section0","6",True)
    error("0:1").check()
    score_input("manual","10",True)
    score_input("section0","0",True)
    error("0:1").uncheck()
    score_input("manual","16",True)
    field(dialog,"manual",17)
    dialog.locator("#paper-review-breakdown summary").click()
    dialog.locator('#paper-review-breakdown [data-id="0"]').click()
    expect(dialog.locator('[name="section0"]')).to_be_focused()
    field(dialog,"section0",5)
    dialog.locator("#paper-review-breakdown summary").click()
    expect(dialog.locator("#paper-review-sections")).not_to_be_visible()
    score_input("section1","10",True)
    expect(dialog.locator("#section0-origin")).to_have_text("手入力を採用 · 計算値 6点と不一致")
    error("0:1").check()
    score_input("manual","17",False)
    score_input("section0","5",False)
    error("0:1").uncheck()
    result("大問の合計は 15点です。自己採点の総合点を保存します。")
    expect(dialog.locator("#paper-score")).to_be_visible()
    submit(dialog)
    row = state(page)["practices"][-1]
    assert row["score"] == 17
    assert row["paper"]["scores"] == [5,None] and row["paper"]["missed"] == ["0:0"]
    assert "correctAnswers" not in json.dumps(row["paper"])

    select_run(2)
    reveal()
    error("1:0").check()
    expect(dialog.locator("#section1-origin")).to_have_text("配点から算出できません")
    dialog.locator('[name="confirmed"]').check()
    result("空欄の採点単位や大問、または自己採点の総合点を入力できます。")
    submit(dialog)
    assert state(page)["practices"][-1]["score"] is None

    select_run(3)
    reveal()
    result("各組で指定された数の大問を選んでください。")
    assert "選択単元" not in dialog.inner_html()
    for number in ["2","3","4"]:
        dialog.locator(f'[name="choice"][value="{number}"]').check()
    dialog.locator(".paper-section").filter(has_text="架空の選択単元B").get_by_text("単元・配点条件",exact=True).click()
    expect(dialog.get_by_text("架空の選択単元B",exact=False)).to_be_visible()
    assert "架空の選択単元D" not in dialog.inner_html()
    error("2:0").check()
    dialog.locator('[name="confirmed"]').check()
    review("得点率 75% · 合計失点 10点")
    dialog.locator('[name="choice"][value="4"]').uncheck()
    dialog.locator('[name="choice"][value="5"]').check()
    assert error("2:0").is_checked()
    assert not dialog.locator('[name="confirmed"]').is_checked()
    result("")
    dialog.locator('[name="choice"][value="5"]').uncheck()
    dialog.locator('[name="choice"][value="4"]').check()
    dialog.locator('[name="confirmed"]').check()
    submit(dialog)
    row = state(page)["practices"][-1]
    assert (row["score"],row["max"],row["paper"]["selected"]) == (30,40,["2","3","4"])
    assert [r["number"] for r in state(page)["reviews"] if r["practiceId"] == row["id"]] == ["3 / 問1"]

    select_run(1)
    reveal()
    dialog.get_by_label("試行",exact=True).select_option("redo")
    dialog.locator('[name="confirmed"]').check()
    review("得点率 100% · 合計失点 0点")
    score_input("manual","20",True)
    submit(dialog)
    expect(page.get_by_text("全問正解（丸つけ確認済み）",exact=False)).to_be_visible()

    go(page,"analytics")
    page.get_by_text("大問・小問別の分析",exact=True).click()
    expect(page.get_by_role("heading",name="大問別得点")).to_be_visible()
    expect(page.get_by_role("heading",name="紙の演習の単元別集計")).to_be_visible()
    unit = page.locator(".row").filter(has=page.get_by_role("heading",name="等加速度運動",exact=True))
    expect(unit.filter(has_text="初見")).to_contain_text("誤答率 100%（1/1問）")
    expect(unit.filter(has_text="初見")).to_contain_text("失点 未確定")
    expect(unit.filter(has_text="解き直し")).to_contain_text("誤答率 0%（0/1問）")
    expect(page.get_by_role("heading",name="熱力学")).to_have_count(0)
    expect(page.get_by_role("heading",name="架空の選択単元D")).to_have_count(0)
    expect(page.get_by_role("heading",name="架空の選択単元B")).to_be_visible()

    go(page,"review")
    row=page.locator(".row:visible").filter(has_text="等加速度運動").first
    if not row.count():
        page.locator("summary").filter(has_text="今後の復習").click()
    expect(row).to_contain_text("架空の物理参考書")
    row.get_by_role("button",name="詳細").click()
    expect(dialog.get_by_text("p. 12–19 · 問題 1–5、例題A",exact=False)).to_be_visible()
    close(dialog)

    page.wait_for_function("navigator.serviceWorker.controller !== null", polling=100)
    page.context.set_offline(True)
    page.reload()
    go(page,"practice")
    select_run(1)
    reveal()
    for key in ("0:0","0:1","1:0"):
        error(key).check()
    confirmed=dialog.locator('[name="confirmed"]')
    confirmed.check()
    score_input("manual","0",True)
    confirmed.uncheck()
    score_input("manual","",False)
    confirmed.check()
    field(dialog,"manual",1)
    field(dialog,"manual","")
    dialog.get_by_role("heading",level=2).click()
    score_input("manual","0",True)
    submit(dialog)
    row=state(page)["practices"][-1]
    assert row["score"] == 0 and row["paper"]["manualScore"] is None
    assert row["paper"]["scores"] == [None,None]
    page.reload()
    expect(page.get_by_role("heading",name="演習履歴")).to_be_visible()
    page.locator(f'[data-action="practice"][data-id="{row["id"]}"]').click()
    score_input("manual","0",True)
    score_input("section0","0",True)
    close(dialog)

    select_run(3)
    reveal()
    for number in ("2","3","5"):
        dialog.locator(f'[name="choice"][value="{number}"]').check()
    error("4:0").check()
    confirmed.check()
    score_input("manual","",False)
    score_input("section0","10",True)
    score_input("section4","",False)
    assert not dialog.locator('[name="section3"]').count()
    edit_score("section4",0)
    score_input("manual","30",True)
    submit(dialog)
    assert state(page)["practices"][-1]["score"] == 30

    page.get_by_role("button",name="テンプレートから記録",exact=True).click()
    dialog.get_by_label("教材・試験回",exact=True).select_option("another-fixture:1")
    submit(dialog,"入力へ")
    reveal()
    error("0:0").check()
    confirmed.check()
    score_input("section0","",False)
    score_input("manual","",False)
    expect(dialog.locator("#paper-score")).to_contain_text("配点未確認")
    field(dialog,"manual",0)
    submit(dialog)
    assert state(page)["practices"][-1]["paper"]["manualScore"] == 0

    select_run(4)
    assert "架空の単位" not in dialog.inner_html()
    reveal()
    assert dialog.locator('[name="missed"][value="0:1"]').count()==1
    error("0:1").check()
    expect(dialog.locator(".paper-section").first.locator('[data-unit-result="1"]')).to_have_text("仮 0 / 3点")
    error("0:2").check()
    expect(dialog.locator(".paper-section").first.locator('[data-unit-result="2"]')).to_have_text("仮 0 / 3点")
    error("0:2").uncheck()
    expect(dialog.locator('[name="unit-0:3"]')).not_to_be_visible()
    edit_score("unit-0:3",2)
    edit_score("unit-1:0",4)
    confirmed.check()
    score_input("manual","",False)
    score_input("section0","",False)
    dialog.get_by_text("合算条件を入力（任意）",exact=True).click()
    dialog.locator('[name="section-sum"][value="0"]').check()
    score_input("section0","",False)
    expect(dialog.locator('[name="unit-0:4"]')).to_have_value("")
    edit_score("unit-0:4",1)
    score_input("section0","8",True)
    dialog.locator('[name="section-sum"][value="1"]').check()
    score_input("section1","",False)
    edit_score("remainder-1",0)
    score_input("section1","4",True)
    score_input("manual","",False)
    review("12 / 20点")
    review("参考")
    dialog.get_by_role("button",name="照合した参考点を使う").click()
    score_input("manual","12",False)
    field(dialog,"manual","")
    dialog.locator('[name="total-sum"]').check()
    score_input("manual","12",True)
    edit_score("unit-0:1",4)
    dialog.locator('[name="unit-0:1"]').locator("xpath=ancestor::details[1]").locator("summary").click()
    expect(dialog.locator('[name="unit-0:1"]')).not_to_be_visible()
    expect(dialog.locator("#paper-score")).to_contain_text("配点の範囲内")
    submit(dialog)
    expect(dialog.locator('[name="unit-0:1"]')).to_be_visible()
    edit_score("unit-0:1",1)
    expect(dialog.locator("#paper-score")).to_contain_text("手入力を保存します")
    expect(dialog.locator(".paper-section").first.locator('[data-unit-result="1"]')).to_contain_text("不一致")
    score_input("manual","13",True)
    submit(dialog)
    row=state(page)["practices"][-1]
    assert row["paper"]["additive"] is False and row["paper"]["manualScore"] is None
    assert row["paper"]["scores"]==[None,None] and row["score"]==13
    assert row["paper"]["unitScoring"]["marks"]=={"0:1":1,"0:3":2,"0:4":1,"1:0":4}
    assert row["paper"]["unitScoring"]["remainders"]=={"1":0}
    assert [r["number"] for r in state(page)["reviews"] if r["practiceId"]==row["id"]]==["1 / 2","1 / 4","1 / 5","2 / 1"]
    page.reload()
    expect(page.get_by_role("heading",name="演習履歴")).to_be_visible()
    page.locator(f'[data-action="practice"][data-id="{row["id"]}"]').click()
    score_input("manual","13",True)
    expect(dialog.locator('[name="unit-0:3"]')).to_have_value("2")
    expect(dialog.locator('[name="unit-0:3"]')).not_to_be_visible()
    close(dialog)

    select_run(5)
    reveal()
    review("200 / 200点")
    expect(dialog.locator("#paper-review-total")).to_be_in_viewport(ratio=1)
    assert not dialog.locator("#paper-sum-options").count()
    for index in range(8):
        error(f"{index}:0").check()
    review("0 / 200点")
    review("得点率 0% · 合計失点 200点")
    expect(dialog.locator("#paper-review-sections li")).to_have_count(8)
    expect(dialog.locator("#paper-review-sections")).not_to_be_visible()
    expect(dialog.locator(".paper-section-edit[open]")).to_have_count(0)
    confirmed.check()
    dialog.evaluate("node=>node.scrollTop=node.scrollHeight")
    expect(dialog.locator("#paper-review-total")).to_be_in_viewport(ratio=1)
    expect(dialog.get_by_role("button",name="保存",exact=True)).to_be_in_viewport(ratio=1)
    score_input("manual","0",True)
    submit(dialog)
    zero=state(page)["practices"][-1]
    assert (zero["score"],zero["max"],zero["paper"]["manualScore"])==(0,200,None)
    page.context.set_offline(False)


def verify_planner(page):
    page.clock.set_fixed_time("2026-12-12T12:00:00Z")
    page.goto(BASE)
    page.wait_for_function("navigator.serviceWorker.controller !== null",polling=100)
    dialog=page.locator("dialog")
    go(page,"review")
    page.get_by_role("button",name="学習時間・段階を設定").click()
    field(dialog,"weekday6",0)
    field(dialog,"start0","2026-01-01")
    submit(dialog)
    expect(dialog).not_to_be_visible()
    page.get_by_role("button",name="学習計画を追加").click()
    field(dialog,"title","架空の手動計画")
    field(dialog,"minutes",20)
    submit(dialog)

    go(page,"practice")
    page.get_by_text("テンプレートの管理",exact=True).click()
    page.get_by_role("button",name="演習テンプレートJSONを読み込む",exact=True).click()
    dialog.get_by_label("JSONファイル").set_input_files(Path(__file__).parent.parent / "templates/practice-templates.json")
    submit(dialog,"読み込む")
    expect(dialog.get_by_label("教材・試験回",exact=True)).to_be_visible()
    dialog.get_by_role("button",name="直前用の確保を切替").click()
    expect(dialog.get_by_label("教材・試験回",exact=True).locator('option:checked')).to_contain_text("確保")
    close(dialog)
    go(page,"review")

    def generate():
        page.get_by_role("button",name="自動計画を作成・見直す").click()
        expect(dialog.get_by_role("heading",name="今日から7日後までの学習計画")).to_be_visible()
        assert dialog.locator("section").count()==8
        assert dialog.evaluate("node => node.scrollWidth <= node.clientWidth + 1")
        assert "運動方程式" not in dialog.inner_html()
        submit(dialog,"この計画を反映")
        expect(dialog).not_to_be_visible()

    generate()
    old=state(page)["plans"]
    assert all(row["date"]!="2026-12-13" for row in old)
    assert not any(row.get("auto",{}).get("run",{}).get("round")==1 for row in old)
    generate()
    assert state(page)["plans"]==old
    attempt=next(row for row in old if row["date"]=="2026-12-12" and row.get("auto",{}).get("run"))
    row=page.locator(".row").filter(has=page.get_by_role("heading",name=plan_label(page,attempt),exact=True))
    row.get_by_role("button",name="時間を記録").click()
    field(dialog,"minutes",20)
    submit(dialog)
    expect(dialog.get_by_role("heading",name="学習タイマー")).to_be_visible()
    close(dialog)
    assert state(page)["sessions"][-1]["planId"]==attempt["id"]

    row.get_by_role("button",name="この回を記録").click()
    expect(dialog.get_by_label("試行",exact=True)).to_have_value("first")
    field(dialog,"manual",0)
    submit(dialog)
    assert next(p for p in state(page)["plans"] if p["id"]==attempt["id"])["done"]
    assert state(page)["practices"][-1]["planId"]==attempt["id"]
    page.context.set_offline(True)
    page.reload()
    generate()
    new=state(page)["plans"]
    assert any(p["title"]=="架空の手動計画" and p["minutes"]==20 for p in new)
    assert next(p for p in new if p["id"]==attempt["id"])["done"]
    assert page.evaluate("document.documentElement.scrollWidth === window.innerWidth")
    page.context.set_offline(False)


def verify_focus(page):
    page.clock.install(time="2026-12-12T12:00:00Z")
    page.goto(BASE)
    page.wait_for_function("navigator.serviceWorker.controller !== null",polling=100)
    dialog=page.locator("dialog")
    card=page.locator("#next-action")
    assert card.get_by_role("button",name="学習開始").count()==0
    # A due review and the existing fictional exercise exercise the linked paths.
    page.evaluate("""async () => {
        const {defaultState}=await import('./core.mjs');
        const s=defaultState();
        s.settings.weeklyMinutes=[120,120,120,120,120,120,120];
        s.practiceTemplates=(await (await fetch('./templates/practice-templates.json')).json()).templates;
        const outline=(await (await fetch('./templates/reference-books.json')).json()).books[0];
        s.books=[{id:'focus-book',title:outline.title,subject:outline.subject,edition:'',unit:'',pages:'',linked:'',numbers:[],outline}];
        s.reviews=[{id:'focus-review-case',title:'架空の復習',number:'1',subject:'物理',unit:'運動方程式',bookId:'',
          practiceId:'',mode:'shared',carry:false,step:0,due:'2026-12-12',history:[{date:'2026-12-11',result:'×'}]}];
        localStorage.setItem('kagejitsu:state:v1',JSON.stringify(s));
    }""")
    page.reload()
    start=card.get_by_role("button",name="学習開始",exact=True)
    expect(start).to_be_visible()
    assert card.locator(".btn.primary").count()==1
    assert start.bounding_box()["y"]+start.bounding_box()["height"] <= page.viewport_size["height"]
    plans=state(page)["plans"]
    assert plans and all(p["date"]=="2026-12-12" for p in plans)
    page.reload()
    assert state(page)["plans"]==plans
    start.click()
    expect(dialog.get_by_text("架空の復習 · 1")).to_be_visible()
    assert not state(page)["plans"][0]["done"]
    dialog.get_by_role("button",name="時間を計測").click()
    page.clock.fast_forward(120000)
    page.context.set_offline(True)
    page.reload()
    # Restore an in-progress timer into the running offline app and redraw the dashboard.
    snapshot=state(page)
    go(page,"review")
    page.locator("#topbar").get_by_role("button",name="設定").click()
    dialog.get_by_role("button",name="JSONを復元").click()
    dialog.get_by_label("JSONファイル").set_input_files({
        "name":"fictional.json", "mimeType":"application/json", "buffer":json.dumps(snapshot).encode()})
    page.once("dialog",lambda prompt:prompt.accept())
    submit(dialog,"内容を確認して復元")
    expect(dialog).not_to_be_visible()
    go(page,"home")
    assert state(page)==snapshot
    card.get_by_role("button",name="学習を再開",exact=True).click()
    dialog.get_by_role("button",name="○",exact=True).click()
    assert len(state(page)["reviews"][0]["history"])==2
    submit(dialog,"この課題を完了")
    expect(dialog.get_by_role("heading",name="学習結果")).to_be_visible()
    current=state(page)
    assert current["timer"] is None
    assert len(current["sessions"])==1
    assert current["sessions"][0]["planId"]==current["reviews"][0]["history"][-1]["planId"]
    assert 1.99 <= current["sessions"][0]["minutes"] <= 2.1
    dialog.get_by_role("button",name="次の学習へ").click()
    assert "等加速度運動" not in dialog.inner_html()
    dialog.get_by_role("button",name="自己採点・結果を記録").click()
    assert "等加速度運動" not in dialog.inner_html()
    field(dialog,"manual",0)
    field(dialog,"focusMinutes",5)
    submit(dialog)
    expect(dialog.get_by_text("0 / 20 点",exact=False)).to_be_visible()
    latest=state(page)
    assert latest["practices"][-1]["score"]==0
    assert latest["practices"][-1]["planId"]==latest["sessions"][-1]["planId"]
    assert len(latest["sessions"])==2
    dialog.get_by_role("button",name="次の学習へ").click()
    expect(dialog.get_by_text("p. 12–19 · 問題 1–5、例題A",exact=False)).to_be_visible()
    dialog.locator(".section-record").get_by_role("button",name="○",exact=True).click()
    expect(dialog.get_by_text("本日の計画完了",exact=True)).to_be_visible()
    latest=state(page)
    close(dialog)
    page.reload()
    expect(card.get_by_text("本日の計画完了",exact=True)).to_be_visible()
    assert state(page)["plans"]==latest["plans"]

    page.clock.set_system_time("2026-12-12T15:00:00Z")
    page.clock.run_for(500)
    expect(start).to_be_visible()
    assert any(p["date"]=="2026-12-13" for p in state(page)["plans"])
    start.click()
    dialog.get_by_role("button",name="後回しにする").click()
    expect(dialog).not_to_be_visible()
    assert any(p.get("deferredOn")=="2026-12-13" and not p["done"] for p in state(page)["plans"])
    assert len(state(page)["reviews"][0]["history"])==2
    page.get_by_role("button",name="今日の残りを調整",exact=True).click()
    field(dialog,"limit",0)
    submit(dialog,"変更案を見る")
    expect(dialog.get_by_role("heading",name="残りの計画を確認")).to_be_visible()
    submit(dialog,"変更を反映")
    expect(card.get_by_text("今日は学習枠がありません")).to_be_visible()



def verify_focus_fallback(page):
    page.clock.set_fixed_time("2026-12-12T12:00:00Z")
    page.goto(BASE)
    card=page.locator("#next-action")
    dialog=page.locator("dialog")
    card.get_by_role("button",name="学習時間と自動計画を設定",exact=True).click()
    submit(dialog)
    expect(card.get_by_role("button",name="学習開始",exact=True)).to_be_visible()
    assert state(page)["practiceTemplates"]==[]
    card.get_by_role("button",name="学習開始",exact=True).click()
    dialog.get_by_role("button",name="演習を記録",exact=True).click()
    field(dialog,"title","架空の手元の問題")
    field(dialog,"score",0)
    field(dialog,"focusMinutes",4)
    submit(dialog)
    expect(dialog.get_by_text("本日の計画完了",exact=True)).to_be_visible()
    current=state(page)
    assert current["plans"][0]["id"]==current["practices"][0]["planId"]==current["sessions"][0]["planId"]
    assert len(current["sessions"])==1 and current["sessions"][0]["minutes"]==4


def verify_adaptive(page):
    page.clock.set_fixed_time("2026-12-12T10:00:00Z")
    page.goto(BASE)
    page.wait_for_function("navigator.serviceWorker.controller !== null",polling=100)
    page.evaluate("""async key=>{
        const {defaultState}=await import('./core.mjs');
        const s=defaultState();
        s.settings.weeklyMinutes=Array(7).fill(180);
        const t=(await (await fetch('./templates/practice-templates.json')).json()).templates[0];
        s.practiceTemplates=[t,{...t,id:'fictional-b',title:'架空の別科目',subject:'化学'}];
        const outline=(await (await fetch('./templates/reference-books.json')).json()).books[0];
        s.books=[{id:'ref',title:outline.title,subject:outline.subject,unit:'',pages:'',linked:'',edition:'',numbers:[],outline}];
        localStorage.setItem(key,JSON.stringify(s));
    }""",KEY)
    page.context.set_offline(True)
    page.reload()
    card=page.locator("#next-action")
    dialog=page.locator("dialog")
    assert len(state(page)["plans"])==2
    assert "等加速度運動" not in page.locator("#main").inner_html()
    assert card.locator(".primary").count()==1
    start=card.locator(".primary")
    assert start.bounding_box()["y"]+start.bounding_box()["height"] < page.viewport_size["height"]-60
    start.click()
    for i,aid in enumerate(["solo","help"]):
        dialog.get_by_role("button",name="自己採点・結果を記録").click()
        dialog.get_by_text("正式名称・教材情報").click()
        dialog.get_by_label("解答時の状況（任意）").select_option(aid)
        dialog.get_by_role("button",name="丸つけ後の詳細を表示").click()
        dialog.locator('[name="confirmed"]').check()
        expect(dialog.locator('[name="manual"]')).to_have_value("20")
        expect(dialog.locator('[name="manual"]')).to_have_attribute("data-auto-score","")
        field(dialog,"focusMinutes",70)
        submit(dialog)
        row=state(page)["practices"][i]
        assert row["aid"]==aid and row["score"]==20 and row["paper"]["manualScore"] is None
        assert state(page)["timer"] is None
        if not i:
            dialog.get_by_role("button",name="次の学習へ").click()
    expect(dialog.get_by_text("本日の計画完了",exact=True)).to_be_visible()
    close(dialog)
    assert len(state(page)["sessions"])==2
    go(page,"analytics")
    evidence=page.locator("#adaptive-evidence")
    evidence.locator("summary").click()
    expect(evidence).to_contain_text("データ不足")
    expect(evidence).to_contain_text("ヒントなどを参照 1 回")
    expect(evidence).to_contain_text("自力全問正解 1 回")
    assert page.evaluate("document.documentElement.scrollWidth === window.innerWidth")
    go(page,"library")
    page.get_by_role("button",name="編集",exact=True).click()
    dialog.get_by_label("同じ単元の補強でこの教材を優先する").check()
    submit(dialog)
    assert state(page)["books"][0]["preferred"]
    go(page,"home")
    page.get_by_role("button",name="学習タイマー",exact=True).click()
    dialog.get_by_role("button",name="手動で学習時間を記録").click()
    field(dialog,"subject","物理")
    field(dialog,"minutes",8)
    dialog.get_by_text("時間の用途（任意）").click()
    dialog.get_by_label("個別に計測した内容").select_option("mark")
    submit(dialog)
    close(dialog)
    page.reload()
    assert state(page)["sessions"][-1]["activity"]=="mark"
    expect(card).to_contain_text("本日の計画完了")
    assert len(state(page)["plans"])==2


def verify_stabilization(page, temp):
    page.clock.install(time="2026-12-11T14:50:00Z")
    page.goto(BASE)
    page.wait_for_function("navigator.serviceWorker.controller !== null",polling=100)
    page.evaluate("""async key=>{
        const {defaultState}=await import('./core.mjs');
        const s=defaultState();
        const date='2026-12-12';
        s.settings.subjects=s.settings.subjects.filter(x=>x.name==='物理');
        s.settings.weeklyMinutes=[120,120,120,120,120,120,120];
        const [t]=(await (await fetch('./templates/practice-templates.json')).json()).templates;
        s.practiceTemplates=[t];
        const [outline]=(await (await fetch('./templates/reference-books.json')).json()).books;
        s.books=[{id:'ref',subject:'物理',title:outline.title,outline,edition:'',unit:'',pages:'',numbers:[],linked:''}];
        s.focusDay='2026-12-11';
        s.plans=[{id:'old',date:'2026-12-11',title:'前日の架空演習',reason:'',minutes:72,done:false,
          auto:{kind:'practice',subject:'物理',run:{templateId:t.id,round:1,attempt:'first'}}},
          {id:'today',date,title:'翌日の架空演習',reason:'',minutes:72,done:false,
          auto:{kind:'practice',subject:'物理',run:{templateId:t.id,round:2,attempt:'first'}}},
          {id:'future',date:'2026-12-13',title:'翌々日の架空演習',reason:'',minutes:72,done:false,
          auto:{kind:'practice',subject:'物理',run:{templateId:t.id,round:3,attempt:'first'}}}];
        s.sessions=[0,1,2].map(i=>({id:'solve'+i,date:'2026-12-10',minutes:25,subject:'物理',activity:'solve'}));
        localStorage.setItem(key,JSON.stringify(s));
    }""",KEY)
    page.reload()
    dialog=page.locator("dialog")
    go(page,"practice")
    page.get_by_role("button",name="テンプレートから記録").click()
    dialog.get_by_label("教材・試験回",exact=True).select_option("fictional-physics-2026:2")
    submit(dialog,"入力へ")
    field(dialog,"manual",0)
    submit(dialog)
    expect(dialog).not_to_be_visible()
    before=state(page)
    assert before["practices"][-1]["score"]==0
    page.context.set_offline(True)
    go(page,"home")
    page.clock.set_system_time("2026-12-11T15:00:00Z")
    page.reload()
    card=page.locator("#next-action")
    expect(card).to_contain_text("第1回")
    expect(card).to_contain_text("制限 60分")
    refreshed=state(page)
    assert refreshed["focusDay"]=="2026-12-12"
    assert refreshed["plans"][:2]==[before["plans"][0],before["plans"][2]]
    assert refreshed["practices"]==before["practices"]
    assert refreshed["sessions"]==before["sessions"]
    assert "等加速度運動" not in page.locator("#main").inner_html()
    page.reload()
    assert state(page)==refreshed
    card.get_by_role("button",name="学習開始",exact=True).click()
    dialog.get_by_role("button",name="試験タイマーを開始（60分）",exact=True).click()
    assert state(page)["timer"]["limit"]==3600000
    page.clock.fast_forward(46*60*1000)
    expect(dialog.get_by_label("残り時間")).to_have_text(re.compile(r"^00:(13|14):\d\d$"))
    assert dialog.locator("#focus-time-up").is_hidden()
    page.reload()
    card.get_by_role("button",name="学習を再開").click()
    expect(dialog.get_by_label("残り時間")).to_be_visible()
    page.clock.fast_forward(15*60*1000)
    expect(dialog.locator("#focus-time-up")).to_be_visible()
    assert dialog.locator('[data-action="focus-clock"]').is_disabled()
    dialog.get_by_role("button",name="自己採点・結果を記録").click()
    field(dialog,"manual",0)
    submit(dialog)
    expect(dialog.get_by_text("本日の計画完了",exact=True)).to_be_visible()
    assert state(page)["sessions"][-1]["minutes"]==60
    close(dialog)
    go(page,"review")
    expired=page.locator("details").filter(has_text="過去の未実施予定")
    expired.locator("summary").click()
    expect(expired).to_contain_text(plan_label(page,before["plans"][0]))
    assert not state(page)["plans"][0]["done"]

    def settings():
        page.locator("#topbar").get_by_role("button",name="設定").click()
        return dialog.locator("#backup-operation-status")

    status=settings()
    expect(status).to_contain_text("未記録")
    with page.expect_download() as exported:
        dialog.get_by_role("button",name="JSONを保存",exact=True).click()
    backup=temp/"stabilization-fictional.json"
    exported.value.save_as(backup)
    expect(status).to_contain_text("最終出力操作")
    expect(status).to_contain_text("保存先でJSONファイルを確認")
    saved=state(page)
    assert json.loads(backup.read_text())==saved
    dialog.get_by_role("button",name="JSONを復元",exact=True).click()
    dialog.get_by_label("JSONファイル").set_input_files(backup)
    page.once("dialog",lambda prompt:prompt.accept())
    submit(dialog,"内容を確認して復元")
    expect(dialog).not_to_be_visible()
    assert state(page)==saved
    page.clock.set_system_time("2026-12-19T16:00:00Z")
    page.reload()
    expect(settings()).to_contain_text("7日以上")
    close(dialog)
    go(page,"home")
    page.get_by_role("button",name="今日の残りを調整",exact=True).click()
    field(dialog,"limit",25)
    submit(dialog,"変更案を見る")
    submit(dialog,"変更を反映")
    expect(card).to_contain_text("第1節 運動の法則")
    expect(card).to_contain_text("p. 12–19")
    expect(card).to_contain_text("問題 1")
    fresh=state(page)
    card.get_by_role("button",name="学習開始",exact=True).click()
    expect(dialog.get_by_text("第1節 運動の法則",exact=False)).to_be_visible()
    dialog.get_by_role("button",name="学習済",exact=True).click()
    assert state(page)["books"]==fresh["books"]
    assert state(page)["reviews"]==fresh["reviews"]


def verify_quick_record(page, temp):
    page.clock.install(time="2026-12-12T10:00:00Z")
    page.goto(BASE)
    page.wait_for_function("navigator.serviceWorker.controller !== null",polling=100)
    material=page.evaluate("""async key=>{
      const {defaultState}=await import('./core.mjs');
      const s=defaultState();
      s.settings.budget=25;
      const template=(await (await fetch('./templates/practice-templates.json')).json()).templates[0];
      const book=(await (await fetch('./templates/reference-books.json')).json()).books[0];
      s.practiceTemplates=[{...template,id:'days',title:'架空の正式な数学問題集',type:'共通テスト過去問',
        year:2021,subject:'数学Ⅰ・A',runs:template.runs.slice(0,2).map((r,i)=>({...r,examDay:i+1}))},
        {...template,id:'makeup',title:'架空の追試験集',type:'共通テスト追試験',year:2025,runs:template.runs.slice(0,1)},
        {...template,id:'pack',title:'駿台パックV',year:2025,runs:template.runs.slice(0,1)}];
      localStorage.setItem(key,JSON.stringify(s));
      const a={...book,id:'a',title:'架空の参考書 A'};
      a.chapters[0].sections.push({id:'other',title:'別の節',problems:[{from:1,to:2}]});
      return [a,{...book,id:'b',title:'架空の参考書 B',chapters:[{title:'別の章',sections:[{id:'motion',title:'番号のない節'}]}]}];
    }""",KEY)
    page.context.set_offline(True)
    page.reload()
    dialog=page.locator("dialog")
    go(page,"practice")
    page.get_by_role("button",name="テンプレートから記録").click()
    picker=dialog.get_by_label("教材・試験回",exact=True)
    expect(picker.locator('option[value="days:1"]')).to_have_text("共テ-数ⅠA-21年-本1-未")
    expect(picker.locator('option[value="days:2"]')).to_have_text("共テ-数ⅠA-21年-本2-未")
    field(dialog,"paper-query","架空の正式な数学問題集")
    expect(picker.locator("option")).to_have_count(2)
    picker.select_option("days:2")
    submit(dialog,"入力へ")
    expect(dialog.get_by_role("heading",level=2)).to_have_text("共テ-数ⅠA-21年-本2-未")
    assert "等加速度運動" not in dialog.inner_html()
    dialog.get_by_text("正式名称・教材情報",exact=True).click()
    expect(dialog.get_by_text("架空の正式な数学問題集 第2回",exact=True)).to_be_visible()
    field(dialog,"manual",0)
    submit(dialog)
    expect(page.get_by_role("heading",name="共テ-数ⅠA-21年-本2-済")).to_be_visible()
    assert state(page)["practices"][0]["title"]=="架空の正式な数学問題集 第2回"
    assert state(page)["practices"][0]["score"]==0
    page.get_by_role("button",name="テンプレートから記録").click()
    dialog.get_by_label("演習状況").select_option("recorded")
    expect(picker.locator("option")).to_have_count(1)
    expect(picker.locator("option")).to_have_text("共テ-数ⅠA-21年-本2-済")
    dialog.get_by_label("演習状況").select_option("new")
    field(dialog,"paper-query","追試験")
    expect(picker.locator("option")).to_have_text("共テ-物理-25年-追-未")
    field(dialog,"paper-query","Vパック")
    expect(picker.locator("option")).to_have_text("パV-物理-1-未")
    assert dialog.evaluate("node => node.scrollWidth <= node.clientWidth + 1")
    close(dialog)

    def import_books(books, update=False):
        go(page,"library")
        page.get_by_role("button",name="参考書の目次JSONを読み込む").click()
        dialog.get_by_label("JSONファイル").set_input_files({
            "name":"fictional-books.json", "mimeType":"application/json",
            "buffer":json.dumps({"kind":"reference-books","version":1,"books":books}).encode()})
        if update:
            page.once("dialog",lambda prompt:prompt.accept())
        submit(dialog,"読み込む")
        expect(dialog).not_to_be_visible()

    def outline(book):
        page.locator("#books .row").filter(has=page.get_by_role("heading",name=book,exact=True)).get_by_role("button",name="目次").click()

    import_books(material)
    outline("架空の参考書 A")
    expect(dialog).to_contain_text("記録した節 0 / 2")
    dialog.get_by_role("button",name="第1節 運動の法則",exact=True).click()
    expect(dialog).to_contain_text("p. 12–19")
    assert "sectionProgress" not in state(page)
    dialog.get_by_role("button",name="学習済",exact=True).click()
    expect(dialog).to_contain_text("最終学習")
    dialog.get_by_text("学習時間・メモ（任意）",exact=True).click()
    field(dialog,"focusMinutes",4)
    field(dialog,"sectionNote","架空のメモ")
    dialog.get_by_role("button",name="○",exact=True).click()
    assert len(state(page)["sectionProgress"])==2
    assert state(page)["reviews"]==[]
    assert state(page)["sessions"][-1]["minutes"]==4
    dialog.get_by_role("button",name="直前の記録を取り消す",exact=True).click()
    assert [r["result"] for r in state(page)["sectionProgress"]]==["studied"]
    assert state(page)["sessions"]==[]
    dialog.get_by_role("button",name="×",exact=True).click()
    dialog.get_by_text("問題ごとの記録",exact=True).click()
    dialog.get_by_role("button",name="1を×で記録").click()
    expect(dialog.get_by_role("heading",name="1 · ×")).to_be_visible()
    dialog.get_by_role("button",name="目次に戻る").click()
    dialog.get_by_role("button",name="別の節",exact=True).click()
    dialog.get_by_text("問題ごとの記録",exact=True).click()
    dialog.get_by_role("button",name="1を○で記録").click()
    assert len(state(page)["reviews"])==2
    assert {r["sectionId"] for r in state(page)["reviews"]}=={"motion","other"}
    assert next(r for r in state(page)["reviews"] if r["sectionId"]=="motion")["due"]=="2026-12-13"
    close(dialog)
    outline("架空の参考書 B")
    expect(dialog).to_contain_text("記録した節 0 / 1")
    dialog.get_by_role("button",name="番号のない節",exact=True).click()
    dialog.get_by_role("button",name="学習済",exact=True).click()
    expect(dialog.get_by_text("問題ごとの記録",exact=True)).to_have_count(0)
    dialog.get_by_role("button",name="目次に戻る").click()
    dialog.get_by_label("節の表示").select_option("remaining")
    expect(dialog.get_by_role("button",name="番号のない節",exact=True)).to_have_count(0)
    close(dialog)

    go(page,"review")
    page.get_by_role("button",name="自動計画を作成・見直す").click()
    submit(dialog,"この計画を反映")
    go(page,"home")
    card=page.locator("#next-action")
    expect(card).to_contain_text("運動の法則")
    card.get_by_role("button",name="学習開始").click()
    dialog.get_by_role("button",name="時間を計測",exact=True).click()
    page.clock.fast_forward(120000)
    dialog.locator(".section-record").get_by_role("button",name="○",exact=True).click()
    expect(dialog.get_by_role("heading",name="学習結果")).to_be_visible()
    recorded=state(page)
    mark=recorded["sectionProgress"][-1]
    assert mark["planId"]==recorded["sessions"][-1]["planId"]
    assert mark["id"]==recorded["sessions"][-1]["id"]
    assert len(recorded["sessions"])==1
    assert 1.99<=recorded["sessions"][0]["minutes"]<=2.1
    assert len(recorded["reviews"])==2
    page.reload()
    assert state(page)==recorded

    material[0]["chapters"][0]["sections"][0]["title"]="更新後の架空の節"
    import_books([material[0]],update=True)
    updated=state(page)
    assert updated["sectionProgress"]==recorded["sectionProgress"]
    assert updated["reviews"]==recorded["reviews"]
    outline("架空の参考書 A")
    expect(dialog).to_contain_text("記録した節 1 / 2")
    expect(dialog.get_by_role("button",name="更新後の架空の節",exact=True)).to_be_visible()
    close(dialog)

    page.locator("#topbar").get_by_role("button",name="設定").click()
    with page.expect_download() as download:
        dialog.get_by_role("button",name="JSONを保存",exact=True).click()
    backup=temp/"fictional-quick-record.json"
    download.value.save_as(backup)
    assert json.loads(backup.read_text())==updated
    dialog.get_by_role("button",name="JSONを復元",exact=True).click()
    dialog.get_by_label("JSONファイル").set_input_files(backup)
    page.once("dialog",lambda prompt:prompt.accept())
    submit(dialog,"内容を確認して復元")
    expect(dialog).not_to_be_visible()
    assert state(page)==updated
    assert page.evaluate("document.documentElement.scrollWidth === window.innerWidth")


def verify_strategy(page, temp):
    page.clock.set_fixed_time("2026-12-12T11:00:00Z")
    page.goto(BASE)
    page.wait_for_function("navigator.serviceWorker.controller !== null", polling=100)
    page.evaluate("""async key=>{
      const {defaultState}=await import('./core.mjs');
      const s=defaultState();
      s.settings.subjects=s.settings.subjects.filter(x=>['物理','化学'].includes(x.name));
      const [t]=(await (await fetch('./templates/practice-templates.json')).json()).templates;
      s.practiceTemplates=[{...t,id:'school',title:'架空の学校用予想問題集',subject:'化学'},
        {...t,id:'past',title:'架空の化学過去問',subject:'化学',type:'共通テスト過去問'},t];
      localStorage.setItem(key,JSON.stringify(s));
    }""",KEY)
    page.context.set_offline(True)
    page.reload()
    go(page,"review")
    page.get_by_role("button",name="学習戦略",exact=True).click()
    dialog=page.locator("dialog")
    dialog.get_by_role("button",name="科目の優先指定を追加").click()
    field(dialog,"subject","物理")
    dialog.get_by_label("優先度").select_option("high")
    field(dialog,"start","2026-12-12")
    field(dialog,"end","2026-12-13")
    submit(dialog)
    expect(dialog).to_contain_text("物理 · 優先")
    dialog.get_by_role("button",name="学校演習を追加").click()
    field(dialog,"subject","化学")
    field(dialog,"date","2026-12-13")
    dialog.get_by_label("自動選定から外す予想問題集（任意）").select_option("school:1")
    submit(dialog)
    expect(dialog).to_contain_text("第1回 · 自動選定から除外")
    assert dialog.evaluate("node=>node.scrollWidth<=node.clientWidth+1")
    dialog.get_by_role("button",name="計画案を確認する").click()
    expect(dialog).to_contain_text("2026-12-13の学校の予想問題演習に備える")
    expect(dialog).to_contain_text("学校演習 · 化学 · 予想問題集")
    submit(dialog,"この計画を反映")
    expect(dialog).not_to_be_visible()
    planned=state(page)["plans"]
    assert all(row.get("auto",{}).get("run",{}) != {"templateId":"school","round":1,"attempt":"first"}
               for row in planned if row["date"]<="2026-12-13")

    page.clock.set_fixed_time("2026-12-13T11:00:00Z")
    page.reload()
    page.get_by_role("button",name="学習戦略",exact=True).click()
    dialog.get_by_role("button",name="結果を記録",exact=True).click()
    expect(dialog.get_by_role("heading",level=2)).to_contain_text("架空の学校用予想問題集")
    expect(dialog.locator('[name="date"]')).to_have_value("2026-12-13")
    field(dialog,"manual",10)
    submit(dialog)
    assert state(page)["practices"][-1]["score"]==10
    assert state(page)["practices"][-1]["paper"]["templateId"]=="school"
    go(page,"analytics")
    expect(page.locator("#main .row").filter(has_text="化学").get_by_text("10 / 20",exact=False)).to_be_visible()

    go(page,"review")
    page.get_by_role("button",name="学習戦略",exact=True).click()
    with page.expect_download() as event:
        dialog.get_by_role("button",name="戦略を書き出す").click()
    exported=temp/"fictional-strategy.json"
    event.value.save_as(exported)
    strategy=json.loads(exported.read_text())
    assert set(strategy)=={"kind","version","priorities","school"}
    before=state(page)
    strategy["priorities"][0]["level"]="highest"
    exported.write_text(json.dumps(strategy))
    dialog.get_by_role("button",name="戦略を読み込む").click()
    dialog.get_by_label("戦略JSONファイル").set_input_files(exported)
    page.once("dialog",lambda prompt:prompt.accept())
    submit(dialog,"確認して読み込む")
    expect(dialog).to_contain_text("物理 · 最優先")
    after=state(page)
    assert after.pop("settings")["strategy"]==strategy
    before.pop("settings")
    assert after==before
    assert page.evaluate("document.documentElement.scrollWidth === window.innerWidth")


def main():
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
        paper = browser.new_context(**playwright.devices["iPhone XR"]).new_page()
        paper.set_default_timeout(7000)
        paper.on("pageerror", lambda error: errors.append(str(error)))
        verify_paper(paper, Path(temp))
        print("PASS paper (iPhone XR profile): v1 migration, spoiler control, mixed marks, conflicts, section choices, analysis, review references, offline")
        planner = browser.new_context(**playwright.devices["iPhone 13"]).new_page()
        planner.set_default_timeout(7000)
        planner.on("pageerror",lambda error: errors.append(str(error)))
        verify_planner(planner)
        print("PASS planner: mobile settings, reserved round, 8-day generation, idempotence, linked time, completion, offline")
        focus = browser.new_context(**playwright.devices["iPhone SE"]).new_page()
        focus.set_default_timeout(7000)
        focus.on("pageerror",lambda error: errors.append(str(error)))
        verify_focus(focus)
        print("PASS focus: first launch, one in-viewport action, resume, linked timer/review/paper, completion, offline JST rollover and adjustment")
        fallback = browser.new_context(**playwright.devices["iPhone SE"]).new_page()
        fallback.on("pageerror",lambda error: errors.append(str(error)))
        verify_focus_fallback(fallback)
        print("PASS focus without templates: settings to linked manual scoring and time")
        adaptive=browser.new_context(**playwright.devices["iPhone SE"]).new_page()
        adaptive.set_default_timeout(7000)
        adaptive.on("pageerror",lambda error: errors.append(str(error)))
        verify_adaptive(adaptive)
        print("PASS adaptive: offline multi-paper day, optional evidence, reference preference, activity tag and completion")
        stabilization=browser.new_context(**playwright.devices["iPhone SE"]).new_page()
        stabilization.set_default_timeout(7000)
        stabilization.on("pageerror",lambda error: errors.append(str(error)))
        verify_stabilization(stabilization,Path(temp))
        print("PASS stabilization: offline JST adaptation, future plans retained, timed first attempt, short reference task, backup timestamp")
        quick=browser.new_context(**playwright.devices["iPhone SE"]).new_page()
        quick.set_default_timeout(7000)
        quick.on("pageerror",lambda error: errors.append(str(error)))
        verify_quick_record(quick,Path(temp))
        print("PASS quick record: filtered exam labels, offline section and problem marks, undo, linked time, reimport and backup")
        strategy=browser.new_context(**playwright.devices["iPhone SE"]).new_page()
        strategy.set_default_timeout(7000)
        strategy.on("pageerror",lambda error: errors.append(str(error)))
        verify_strategy(strategy,Path(temp))
        print("PASS strategy: offline priorities, school preparation and scoring, separate JSON import/export")
        assert not errors, errors


if __name__ == "__main__":
    main()
