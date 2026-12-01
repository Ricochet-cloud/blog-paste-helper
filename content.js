// 블로그 붙여넣기 도우미 v0.4
// 네이버 스마트에디터 ONE 화면에 패널을 띄우고,
// "[이미지 N]" 블록 형식의 글을 사진(이미지 컴포넌트) 순서대로 넣는다.
//
// 입력 형식
//   [맨 위]            ← 첫 이미지보다 위에 들어갈 글
//   ...
//   [이미지 1]         ← 1번째 이미지(또는 슬라이드/콜라주 묶음) 아래에 들어갈 글
//   ...
//   [이미지 2 — 성심당 슬라이드]   ← 대괄호 안 설명은 무시됨
//   ...

(() => {
  if (window.__blogPasteHelperLoaded) return;
  window.__blogPasteHelperLoaded = true;

  const COMPONENT_SEL = '.se-component';
  const IMAGE_CLASS_RE = /^se-(image|imageStrip|imageGroup|imageSlide|slide|gallery)$/;
  const NON_IMAGE_CLASS_RE = /^se-(sticker|oglink|map|video|oembed|documentTitle|text|quotation|horizontalLine)$/;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------- 에디터 탐색 ----------

  function editorReady() {
    return !!document.querySelector('.se-content, .se-components-wrap, ' + COMPONENT_SEL);
  }

  function getComponents() {
    return [...document.querySelectorAll(COMPONENT_SEL)];
  }

  function isImageComp(el) {
    const classes = [...el.classList];
    if (classes.some((c) => IMAGE_CLASS_RE.test(c))) return true;
    if (classes.some((c) => NON_IMAGE_CLASS_RE.test(c))) return false;
    return !!el.querySelector('img');
  }

  function isTextComp(el) {
    return el.classList.contains('se-text');
  }

  function isEmptyText(el) {
    return el.textContent.replace(/[​\s]/g, '') === '';
  }

  function getImageComps() {
    return getComponents().filter(isImageComp);
  }

  // ---------- 입력 파싱 ----------

  function parseBlocks(raw) {
    const HEAD = /^\s*\[\s*(맨\s*위|이미지\s*(\d+))[^\]]*\]\s*$/;
    const blocks = [];
    let cur = null;
    for (const line of raw.replace(/\r/g, '').split('\n')) {
      const m = line.match(HEAD);
      if (m) {
        cur = { target: m[2] ? parseInt(m[2], 10) : 0, lines: [] };
        blocks.push(cur);
      } else if (cur) {
        cur.lines.push(line);
      }
    }
    return blocks
      .map((b) => ({ target: b.target, text: b.lines.join('\n').replace(/^\n+|\n+$/g, '') }))
      .filter((b) => b.text.length > 0);
  }

  // ---------- 커서 / 붙여넣기 ----------

  // 스마트에디터는 숨겨진 iframe으로 키 입력을 받는다.
  // activeElement가 IFRAME이면 그 안쪽의 실제 입력 요소를 찾아 내려간다.
  function inputTarget() {
    let el = document.activeElement || document.body;
    while (el && el.tagName === 'IFRAME') {
      let doc;
      try {
        doc = el.contentDocument;
      } catch (_) {
        break;
      }
      if (!doc) break;
      el = doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : doc.body;
    }
    return el || document.body;
  }

  function describe(el) {
    if (!el) return 'null';
    const cls = [...(el.classList || [])].join('.');
    const where = el.ownerDocument === document ? '' : ' (iframe 안)';
    return `${el.tagName}${el.id ? '#' + el.id : ''}${cls ? '.' + cls : ''}${where}`;
  }

  function pasteText(text) {
    const target = inputTarget();
    const win = target.ownerDocument.defaultView;
    const dt = new win.DataTransfer();
    dt.setData('text/plain', text);
    const ev = new win.ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
    target.dispatchEvent(ev);
    if (!ev.defaultPrevented) {
      // 에디터가 paste 이벤트를 처리하지 않았으면 직접 입력 시도
      target.ownerDocument.execCommand('insertText', false, text);
      return 'insertText';
    }
    return 'paste';
  }

  function totalTextLength() {
    return getComponents().reduce((n, c) => n + c.textContent.length, 0);
  }

  function pointerClick(el, pos = 'center') {
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    const opts = {
      bubbles: true, cancelable: true, view: window,
      clientX: pos === 'end' ? r.right - 2 : r.left + r.width / 2,
      clientY: r.top + r.height / 2, button: 0,
    };
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      const Ctor = t.startsWith('pointer') ? PointerEvent : MouseEvent;
      el.dispatchEvent(new Ctor(t, opts));
    }
  }

  let logHook = null;
  const TOP_KEY = 'blogPasteHelper.topStrategy';

  const normalize = (s) => s.replace(/[​\s]+/g, '');
  const probeOf = (text) => normalize(text).slice(0, 8);

  function titleParagraph() {
    return document.querySelector('.se-documentTitle .se-text-paragraph, .se-documentTitle [contenteditable]');
  }

  function loadTopStrategy() {
    try { return localStorage.getItem(TOP_KEY); } catch (_) { return null; }
  }
  function saveTopStrategy(name) {
    try { localStorage.setItem(TOP_KEY, name); } catch (_) {}
  }

  // 사진 N을 선택한 채 붙여넣기 → 에디터가 사진 바로 아래에 새 글 줄을 만든다 (v0.3 테스트로 확인)
  async function insertAfterImage(target, text) {
    const imgs = getImageComps();
    const anchor = imgs[target - 1];
    if (!anchor) throw new Error(`이미지 ${target}이(가) 없어요. 에디터의 이미지 묶음은 ${imgs.length}개예요.`);
    pointerClick(anchor.querySelector('img') || anchor);
    await sleep(250);
    pasteText(text);
    await sleep(500);
    const comps = getComponents();
    const next = comps[comps.indexOf(anchor) + 1];
    if (!(next && isTextComp(next) && normalize(next.textContent).includes(probeOf(text)))) {
      throw new Error(`이미지 ${target} 아래에 들어갔는지 확인이 안 돼요. 화면을 확인해 주세요.`);
    }
    return 'paste';
  }

  // 맨 위(제목과 첫 사진 사이)에 넣는 방법들
  const TOP_STRATEGIES = [
    {
      // 첫 사진 위에 이미 글 줄이 있으면 그 줄을 클릭하고 붙여넣기 (제목을 건드리지 않아 안전)
      name: '첫사진위줄',
      available: () => {
        const comps = getComponents();
        const prev = comps[comps.indexOf(getImageComps()[0]) - 1];
        return prev && isTextComp(prev) ? prev : null;
      },
      run: async (text, prev) => {
        const para = prev.querySelector('.se-text-paragraph') || prev;
        pointerClick(para, 'end');
        await sleep(250);
        pasteText(isEmptyText(prev) ? text : '\n' + text);
      },
    },
    {
      // 제목 끝을 클릭하고 줄바꿈+글을 붙여넣기 (제목에 들어갈 위험이 있어 테스트로 확인 후 사용)
      name: '제목끝',
      available: () => titleParagraph(),
      run: async (text, title) => {
        pointerClick(title, 'end');
        await sleep(250);
        pasteText('\n' + text);
      },
    },
  ];

  async function insertTop(text, { allowUnverified = false } = {}) {
    const imgs = getImageComps();
    if (!imgs.length) throw new Error('에디터에서 이미지를 못 찾았어요.');
    const verified = loadTopStrategy();
    const tried = [];
    for (const s of TOP_STRATEGIES) {
      const ctx = s.available();
      if (!ctx) continue;
      if (s.name === '제목끝' && !allowUnverified && verified !== s.name) {
        tried.push(`${s.name}:미확인`);
        continue;
      }
      const titleBefore = titleParagraph()?.textContent || '';
      await s.run(text, ctx);
      await sleep(500);
      const comps = getComponents();
      const between = comps.slice(1, comps.indexOf(getImageComps()[0]));
      const ok = between.some((c) => isTextComp(c) && normalize(c.textContent).includes(probeOf(text)));
      const titleChanged = (titleParagraph()?.textContent || '') !== titleBefore;
      tried.push(`${s.name}:${ok ? '성공' : '실패'}${titleChanged ? '(제목 바뀜!)' : ''}`);
      logHook?.(`맨 위 ${s.name} → ${ok ? '성공' : '실패'}${titleChanged ? ' / 제목이 바뀌었어요, 제목을 확인하세요' : ''}`);
      if (ok) {
        saveTopStrategy(s.name);
        return s.name;
      }
      if (titleChanged) break;
    }
    throw new Error(`맨 위에 넣지 못했어요 [${tried.join(', ') || '방법 없음'}]` +
      (tried.some((t) => t.includes('미확인')) ? ' → [맨 위 테스트]를 먼저 눌러주세요.' : ''));
  }

  async function insertBlock(block) {
    const before = totalTextLength();
    const how = block.target === 0 ? await insertTop(block.text) : await insertAfterImage(block.target, block.text);
    return { how, changed: totalTextLength() !== before };
  }

  // ---------- 클립보드 ----------

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    }
  }

  function flash(el) {
    const prev = el.style.outline;
    el.style.outline = '3px solid #e8590c';
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setTimeout(() => (el.style.outline = prev), 2500);
  }

  // ---------- 진단 ----------

  function diagnose() {
    const comps = getComponents();
    const lines = [
      `URL: ${location.href}`,
      `컴포넌트 수: ${comps.length}, 이미지로 인식: ${getImageComps().length}`,
      `activeElement: ${describe(document.activeElement)} → 입력 대상: ${describe(inputTarget())}`,
      '---',
    ];
    comps.forEach((c, i) => {
      const imgCount = c.querySelectorAll('img').length;
      const text = c.textContent.replace(/[​\s]+/g, ' ').trim().slice(0, 30);
      const tag = isImageComp(c) ? '[IMG]' : isTextComp(c) ? '[TXT]' : '[ ? ]';
      lines.push(`${i} ${tag} class="${c.className}" img=${imgCount} text="${text}"`);
    });
    return lines.join('\n');
  }

  // ---------- 패널 UI ----------

  function buildPanel() {
    const host = document.createElement('div');
    host.id = 'blog-paste-helper';
    host.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        .box{width:320px;background:#fffdf7;border:1px solid #c9b99a;border-radius:10px;
             box-shadow:0 4px 16px rgba(0,0,0,.18);font:13px/1.5 sans-serif;color:#222}
        .hd{display:flex;justify-content:space-between;align-items:center;padding:8px 12px;
            background:#5c4630;color:#fff;border-radius:10px 10px 0 0;cursor:pointer}
        .bd{padding:10px 12px}
        textarea{width:100%;height:150px;box-sizing:border-box;font:12px monospace;
                 border:1px solid #c9b99a;border-radius:6px;padding:6px;resize:vertical}
        .row{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap}
        button{flex:1;padding:6px 4px;border:1px solid #5c4630;background:#fff;border-radius:6px;
               cursor:pointer;font-size:12px}
        button.main{background:#5c4630;color:#fff}
        .st{margin-top:8px;white-space:pre-wrap;font-size:12px;max-height:140px;overflow:auto;color:#444}
        .hidden{display:none}
      </style>
      <div class="box">
        <div class="hd"><b>붙여넣기 도우미</b><span id="tg">접기</span></div>
        <div class="bd" id="bd">
          <textarea id="in" placeholder="[맨 위]&#10;들어가며 문단…&#10;&#10;[이미지 1]&#10;사진 1 아래 글…"></textarea>
          <div class="row">
            <button class="main" id="auto">자동 넣기</button>
            <button id="next">반자동: 다음 블록</button>
          </div>
          <div class="row">
            <button id="check">블록 확인</button>
            <button id="test">맨 위 테스트</button>
            <button id="diag">진단 복사</button>
          </div>
          <div class="st" id="st">글 블록을 붙여넣고 [블록 확인]부터 눌러보세요.</div>
        </div>
      </div>`;
    document.body.appendChild(host);

    const $ = (id) => root.getElementById(id);
    const status = (msg) => ($('st').textContent = msg);
    let semiIdx = 0;

    // 에디터가 패널 입력 키를 가로채지 않도록
    for (const t of ['keydown', 'keyup', 'keypress', 'paste', 'input']) {
      $('in').addEventListener(t, (e) => e.stopPropagation());
    }
    $('in').addEventListener('input', () => (semiIdx = 0));

    $('tg').parentElement.addEventListener('click', () => {
      const bd = $('bd');
      bd.classList.toggle('hidden');
      $('tg').textContent = bd.classList.contains('hidden') ? '펼치기' : '접기';
    });

    $('check').addEventListener('click', () => {
      const blocks = parseBlocks($('in').value);
      const imgs = getImageComps().length;
      const maxT = Math.max(0, ...blocks.map((b) => b.target));
      status(
        `블록 ${blocks.length}개 / 에디터 이미지 묶음 ${imgs}개\n` +
          blocks.map((b) => `· ${b.target === 0 ? '맨 위' : '이미지 ' + b.target}: ${b.text.slice(0, 20)}…`).join('\n') +
          (maxT > imgs ? `\n⚠ 이미지 ${maxT}까지 필요한데 에디터엔 ${imgs}개뿐이에요.` : '')
      );
    });

    $('auto').addEventListener('click', async () => {
      const blocks = parseBlocks($('in').value).sort((a, b) => b.target - a.target);
      if (!blocks.length) return status('블록이 없어요. [이미지 N] 형식인지 확인해 주세요.');
      const log = [];
      for (const b of blocks) {
        const label = b.target === 0 ? '맨 위' : `이미지 ${b.target}`;
        try {
          const r = await insertBlock(b);
          log.push(`${r.changed ? '✓' : '?'} ${label} (${r.how})`);
        } catch (e) {
          log.push(`✗ ${label}: ${e.message}`);
        }
        status(log.join('\n'));
        await sleep(300);
      }
      log.push('\n안 들어간 블록은 [반자동]으로 넣어주세요.');
      status(log.join('\n'));
    });

    $('next').addEventListener('click', async () => {
      const blocks = parseBlocks($('in').value).sort((a, b) => a.target - b.target);
      if (!blocks.length) return status('블록이 없어요.');
      if (semiIdx >= blocks.length) {
        semiIdx = 0;
        return status('끝! 다시 누르면 처음부터예요.');
      }
      const b = blocks[semiIdx];
      const imgs = getImageComps();
      const anchor = b.target === 0 ? imgs[0] : imgs[b.target - 1];
      await copyText(b.text);
      let msg;
      if (b.target === 0) {
        const title = titleParagraph();
        if (title) pointerClick(title, 'end');
        msg = '제목 끝을 클릭해뒀어요. Enter를 누른 뒤 Ctrl+V 하세요.';
      } else if (anchor) {
        pointerClick(anchor.querySelector('img') || anchor);
        flash(anchor);
        msg = '주황 테두리 사진을 선택해뒀어요. 바로 Ctrl+V 하세요.';
      } else {
        msg = `이미지 ${b.target}이(가) 없어요.`;
      }
      status(`(${semiIdx + 1}/${blocks.length}) 복사됨\n${msg}`);
      semiIdx++;
    });

    $('test').addEventListener('click', async () => {
      const log = [];
      logHook = (m) => log.push('  ' + m);
      let result;
      try {
        const how = await insertTop('맨 위 테스트', { allowUnverified: true });
        result = `✓ 맨 위 넣기 성공 (${how}) — 이제 자동 넣기에서 이 방법을 써요`;
      } catch (e) {
        result = `✗ ${e.message}`;
      }
      logHook = null;
      const report = `[맨 위 테스트 v0.4]\n${log.join('\n')}\n${result}\n` + diagnose();
      await copyText(report);
      status(report.slice(0, 400) + '\n\n결과를 복사했어요. Claude한테 붙여넣어 주세요.');
    });

    $('diag').addEventListener('click', async () => {
      const report = diagnose();
      await copyText(report);
      status('진단 결과를 복사했어요. Claude한테 붙여넣어 주세요.\n\n' + report.slice(0, 400));
    });
  }

  // 에디터가 있는 프레임에서만 패널을 띄운다
  let tries = 0;
  const timer = setInterval(() => {
    if (editorReady() && document.body) {
      clearInterval(timer);
      buildPanel();
    } else if (++tries > 60) {
      clearInterval(timer);
    }
  }, 1000);
})();
