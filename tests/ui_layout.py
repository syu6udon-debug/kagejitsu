"""Measure responsive layouts and optionally capture the v1.6.0 comparison."""
import argparse
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from browser import BASE, KEY, close, field, go, submit

WIDTHS = (320, 375, 390, 414, 1280)
PACK_TITLE = "２０２７ 共通テスト 実戦問題パックⅤ 化学"
DEVICE_HEIGHTS = {320: 568, 375: 667, 390: 844, 414: 896}


def seed(page, url, theme):
    page.clock.set_fixed_time("2026-12-14T16:00:00Z")
    page.goto(url)
    page.wait_for_function("navigator.serviceWorker.controller !== null")
    page.evaluate("""async ({key,theme,title})=>{
      const {defaultState}=await import('./core.mjs');
      const s=defaultState();
      s.settings.theme=theme;
      const base={title,subject:'化学',publisher:'架空出版社',year:2027,type:'予想問題集',mode:'common',curriculum:'new',
         source:{status:'fictional',description:'画面検証用の架空の配点です。'}};
      const questions=[{number:'1',unit:'架空の分野と単元',points:20,answerNumbers:['1','2'],
         grading:{kind:'allCorrect',note:'長い補足が折り返されることを確認するための架空データです。'}}];
      const sections=[{number:'1',points:50,field:'架空分野',questions},{number:'2',points:50}];
      s.practiceTemplates=[
        {...base,id:'pack-ui',runs:[{round:1,sections}]},
        {...base,id:'long-ui',title:'検証用の長い教材名称'+('長い教材名'.repeat(20)),runs:[{round:1,sections}]},
      ];
      const [outline]=(await (await fetch('./templates/reference-books.json')).json()).books;
      s.books=[{id:'ui-book',title:outline.title,subject:outline.subject,outline,edition:'',unit:'',pages:'',numbers:[],linked:''}];
      s.plans=[
        {id:'today',date:'2026-12-15',title:'架空の今日の演習',reason:'画面検証用',minutes:70,done:false,
         auto:{kind:'practice',subject:'化学',run:{templateId:'pack-ui',round:1,attempt:'first'}}},
        {id:'future',date:'2026-12-16',title:'架空の明日の計画',reason:'画面検証用',minutes:10,done:false},
        {id:'past',date:'2026-12-14',title:'架空の過去の計画',reason:'画面検証用',minutes:15,done:true}
      ];
      localStorage.setItem(key,JSON.stringify(s));
    }""", {"key": KEY, "theme": theme, "title": PACK_TITLE})
    page.reload()


def dialog_layout(page):
    dialog = page.locator("dialog")
    expect(dialog).to_be_visible()
    violations = dialog.evaluate("""dialog=>{
      const overflow=[];
      const header=dialog.querySelector('.dialog-head');
      const title=header.querySelector('h2').getBoundingClientRect();
      const close=header.querySelector('button').getBoundingClientRect();
      if (title.right>close.left+1 || close.width<44 || close.height<44) overflow.push('header');
      if (dialog.scrollWidth>dialog.clientWidth+1) overflow.push('dialog scrollWidth');
      for (const control of dialog.querySelectorAll('input:not([type="hidden"]), select, textarea')) {
        if (!control.getClientRects().length) continue;
        const container=control.closest('.score-control,label,.dialog-body');
        const rect=control.getBoundingClientRect(), parent=container.getBoundingClientRect();
        if (rect.right>parent.right+1 || rect.left<parent.left-1) overflow.push(control.name);
      }
      for (const grid of dialog.querySelectorAll('.form-grid')) {
        const children=[...grid.children].filter(el=>el.getClientRects().length);
        for (let i=0;i<children.length;i++) for (let j=i+1;j<children.length;j++) {
          const a=children[i].getBoundingClientRect(), b=children[j].getBoundingClientRect();
          if (a.right>b.left+1 && b.right>a.left+1 && a.bottom>b.top+1 && b.bottom>a.top+1) overflow.push('grid overlap');
        }
      }
      return [...new Set(overflow)];
    }""")
    assert not violations, violations


def paper_dialog(page, key="pack-ui:1"):
    page.get_by_role("button", name="テンプレートから記録", exact=True).click()
    dialog = page.locator("dialog")
    dialog.get_by_label("教材・試験回", exact=True).select_option(key)
    submit(dialog, "入力へ")
    return dialog


def verify_pack_search(page):
    page.get_by_role("button",name="テンプレートから記録",exact=True).click()
    dialog=page.locator("dialog")
    search=dialog.get_by_role("searchbox",name="教材・試験回を検索")
    options=dialog.get_by_label("教材・試験回",exact=True).locator("option")
    for query in (PACK_TITLE,"パV-化学-1-未"):
        search.fill(query)
        expect(options).to_have_text(["パV-化学-1-未"])
    close(dialog)


def control_boxes(dialog):
    return dialog.evaluate("""dialog=>{
      const date=dialog.querySelector('input[name=date]').getBoundingClientRect();
      const attempt=dialog.querySelector('select[name=attempt]').getBoundingClientRect();
      const column=dialog.querySelector('input[name=date]').closest('label').getBoundingClientRect();
      const y=Math.min(date.bottom,attempt.bottom)-Math.max(date.top,attempt.top);
      return {dateWidth:date.width,columnWidth:column.width,
        overlap:y>0?Math.max(0,Math.min(date.right,attempt.right)-Math.max(date.left,attempt.left)):0,
        sameRow:Math.abs(date.top-attempt.top)<4};
    }""")


def contrast(page):
    ratios=page.evaluate("""()=>{
      const foreground=getComputedStyle(document.documentElement);
      const rgb=key=>foreground.getPropertyValue(key).trim().match(/#(..)(..)(..)/).slice(1).map(x=>parseInt(x,16)/255);
      const luminance=key=>rgb(key).map(x=>x<=.04045 ? x/12.92 : ((x+.055)/1.055)**2.4)
        .reduce((value,x,i)=>value+x*[.2126,.7152,.0722][i],0);
      const ratio=(a,b)=>{const pair=[luminance(a),luminance(b)].sort((x,y)=>y-x); return (pair[0]+.05)/(pair[1]+.05)};
      return [ratio('--text','--surface'),ratio('--muted','--surface'),ratio('--control-line','--paper')];
    }""")
    assert ratios[0]>=4.5 and ratios[1]>=4.5 and ratios[2]>=3, ratios
    return ",".join(f"{r:.2f}" for r in ratios)


def verify(page, width, theme):
    seed(page, BASE, theme)
    check_errors=[]
    page.on("pageerror", lambda error: check_errors.append(str(error)))
    start=page.locator("#next-action").get_by_role("button",name="学習開始",exact=True)
    expect(start).to_be_visible()
    assert start.bounding_box()["y"]+44 < page.viewport_size["height"]
    start.click()
    dialog_layout(page)
    close(page.locator("dialog"))

    major={
        "practice": ["手動で記録"],
        "library": ["教材を登録", "目次"],
        "review": ["学習計画を追加", "復習問題を追加", "学習戦略", "学習時間・段階を設定"],
        "analytics": ["目標得点率", "志望校を追加", "ChatGPT用レポート"],
    }
    for route,buttons in major.items():
        go(page,route)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"),route
        if route=="review":
            expect(page.get_by_role("heading",name="パV-化学-1-未",exact=True)).to_be_visible()
            expect(page.get_by_text("架空の明日の計画",exact=True)).not_to_be_visible()
        for name in buttons:
            page.get_by_role("button",name=name,exact=True).click()
            dialog_layout(page)
            if name=="学習戦略":
                for target in ["科目の優先指定を追加","学校演習を追加"]:
                    page.locator("dialog").get_by_role("button",name=target,exact=True).click()
                    dialog_layout(page)
                    close(page.locator("dialog"))
                    page.get_by_role("button",name=name,exact=True).click()
            if name=="目次":
                page.locator("dialog").get_by_role("button",name="第1節 運動の法則",exact=True).click()
                dialog_layout(page)
                page.locator("dialog").get_by_role("button",name="学習済",exact=True).click()
                page.locator("dialog").get_by_role("button",name="直前の記録を取り消す",exact=True).click()
            close(page.locator("dialog"))
    page.locator("#topbar").get_by_role("button",name="設定").click()
    dialog_layout(page)
    close(page.locator("dialog"))
    go(page,"practice")
    if width==414:
        verify_pack_search(page)
    dialog=paper_dialog(page)
    dialog_layout(page)
    expect(dialog.get_by_role("heading",name="パV-化学-1-未")).to_be_visible()
    assert control_boxes(dialog)["sameRow"] == (width==1280)
    expect(dialog.locator("#paper-max")).to_have_text("/ 100点")
    field(dialog,"date","2026-12-14")
    dialog.get_by_label("試行",exact=True).select_option("redo")
    field(dialog,"manual",0)
    assert "架空の分野と単元" not in dialog.inner_html()
    dialog.get_by_role("button",name="丸つけ後の詳細を表示",exact=True).click()
    dialog_layout(page)
    assert dialog.locator('[name="date"]').input_value()=="2026-12-14"
    assert dialog.locator('[name="attempt"]').input_value()=="redo"
    assert dialog.locator('[name="manual"]').input_value()=="0"
    dialog.locator('[name="missed"]').first.check()
    dialog.get_by_text("単元・配点条件",exact=True).click()
    expect(dialog.get_by_text("架空の分野と単元",exact=False)).to_be_visible()
    if width==414:
        # Exercise the viewport branch with an OSK-sized visible region. Desktop
        # Playwright cannot display or validate an iOS software keyboard.
        page.evaluate("""()=>{
          Object.defineProperty(visualViewport,'height',{configurable:true,value:350});
          visualViewport.dispatchEvent(new Event('resize'));
        }""")
        expect(dialog).to_have_attribute("data-keyboard", "")
        assert dialog.bounding_box()["height"]<=335
        dialog_layout(page)
    submit(dialog)
    expect(dialog).not_to_be_visible()
    if width==414:
        page.evaluate("""()=>{
          delete visualViewport.height;
          visualViewport.dispatchEvent(new Event('resize'));
        }""")
    result=page.evaluate("key=>JSON.parse(localStorage.getItem(key)).practices.at(-1)",KEY)
    assert (result["score"],result["date"],result["attempt"])==(0,"2026-12-14","redo")
    assert result["paper"]["missed"]==["0:0"]
    expect(page.get_by_role("heading",name="パV-化学-1-済",exact=True)).to_be_visible()
    dialog=paper_dialog(page,"long-ui:1")
    dialog_layout(page)
    expect(dialog.get_by_role("button",name="保存",exact=True)).to_be_enabled()
    close(dialog)
    assert not check_errors, check_errors
    print(f"PASS {width}px {theme} · contrast {contrast(page)}")


def compare(browser, context_options, baseline, directory):
    directory.mkdir(parents=True,exist_ok=True)
    for name,url in [("before",baseline),("after",BASE)]:
        with browser.new_context(**context_options) as context:
            page=context.new_page()
            seed(page,url,"dark")
            go(page,"practice")
            dialog=paper_dialog(page)
            page.evaluate("document.fonts.ready")
            page.screenshot(path=directory/f"{name}.png")
            # Model the date control requesting more room than a narrow grid track.
            page.add_style_tag(content='input[type=date] { min-inline-size: 190px !important }')
            geometry=control_boxes(dialog)
            print(name,geometry)
            assert (geometry["overlap"]>0 and geometry["sameRow"]) if name=="before" else geometry["overlap"]==0
            page.screenshot(path=directory/f"{name}-stress.png")
            if name=="after":
                dialog_layout(page)


def context_options(playwright,width):
    if width==1280:
        return {"viewport":{"width":1280,"height":900},"device_scale_factor":1}
    device=dict(playwright.devices["iPhone XR"])
    device.update(viewport={"width":width,"height":DEVICE_HEIGHTS[width]},device_scale_factor=1)
    return device


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--engine",choices=["chromium","webkit"],default="chromium")
    parser.add_argument("--baseline")
    parser.add_argument("--screenshots",type=Path,default=Path("/tmp/kage-ui-comparison"))
    args=parser.parse_args()
    with sync_playwright() as playwright:
        if args.engine=="webkit":
            browser=playwright.webkit.launch()
        else:
            browser=playwright.chromium.launch(executable_path=os.environ.get("CHROMIUM_BIN","/usr/bin/chromium"))
        if args.baseline:
            compare(browser,context_options(playwright,414),args.baseline,args.screenshots)
        for width in WIDTHS:
            for theme in ("light","dark"):
                with browser.new_context(**context_options(playwright,width)) as context:
                    page=context.new_page()
                    page.set_default_timeout(7000)
                    verify(page,width,theme)
        print(f"PASS layout engine {args.engine} {browser.version}")
        browser.close()


if __name__=="__main__":
    main()
