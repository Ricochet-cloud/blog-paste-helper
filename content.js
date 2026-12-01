// 블로그 붙여넣기 도우미 v0.3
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

  function placeCaret(el, atEnd) {
    el.scrollIntoView({ block: 'center' });
    for (const t of ['mousedown', 'mouseup', 'click']) {
      el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }));
    }
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(!atEnd);
    sel.removeAllRanges();
    sel.addRange(range);
  }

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

  function pointerClick(el) {
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    const opts = {
      bubbles: true, cancelable: true, view: window,
      clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0,
    };
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      const Ctor = t.startsWith('pointer') ? PointerEvent : MouseEvent;
      el.dispatchEvent(new Ctor(t, opts));
    }
  }

  // 크롬은 KeyboardEvent 생성자의 keyCode를 무시해서 직접 덮어쓴다
  function pressEnter() {
    const target = inputTarget();
    const win = target.ownerDocument.defaultView;
    for (const type of ['keydown', 'keypress', 'keyup']) {
      const ev = new win.KeyboardEvent(type, { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'keyCode', { get: () => 13 });
      Object.defineProperty(ev, 'which', { get: () => 13 });
      target.dispatchEvent(ev);
    }
  }

  function textCompAt(comps, i) {
    const c = comps[i];
    return c && isTextComp(c) ? c : null;
  }

  // 이미지 N 아래(또는 맨 위)에 쓸 텍스트 줄을 찾고, 없으면 만든다
  async function getSlot(target) {
    const imgs = getImageComps();
    if (imgs.length === 0) throw new Error('에디터에서 이미지를 못 찾았어요. 진단 결과를 보내주세요.');
    const anchor = target === 0 ? imgs[0] : imgs[target - 1];
    if (!anchor) throw new Error(`이미지 ${target}이(가) 없어요. 에디터의 이미지 묶음은 ${imgs.length}개예요.`);

    const neighborIdx = () => getComponents().indexOf(anchor) + (target === 0 ? -1 : 1);
    let comp = textCompAt(getComponents(), neighborIdx());

    if (!comp) {
      const countBefore = getComponents().length;
      const tried = [];
      // 성공했던 방법을 먼저 시도
      const order = [...LINE_STRATEGIES].sort((a, b) => (b.name === lastLineStrategy) - (a.name === lastLineStrategy));
      for (const s of order) {
        await selectAnchor(target, anchor);
        s.run();
        await sleep(400);
        comp = textCompAt(getComponents(), neighborIdx());
        tried.push(`${s.name}:${comp ? '성공' : '실패'}`);
        logHook?.(`줄 만들기 ${s.name} → ${comp ? '성공' : '실패'} (입력 대상 ${describe(inputTarget())})`);
        if (comp) {
          lastLineStrategy = s.name;
          break;
        }
      }
      if (!comp) {
        const grew = getComponents().length > countBefore;
        throw new Error(
          `이미지 ${target} ${target === 0 ? '위' : '아래'}에 줄을 못 만들었어요` +
            (grew ? ' (줄은 생겼는데 다른 위치예요)' : '') + ` [${tried.join(', ')}]`
        );
      }
    }
    const para = comp.querySelector('.se-text-paragraph') || comp.querySelector('p') || comp;
    return { comp, para, empty: isEmptyText(comp) };
  }

  // 줄을 만들 기준 위치 선택: 맨 위면 제목 끝, 아니면 사진 선택
  async function selectAnchor(target, anchor) {
    if (target === 0) {
      const title = document.querySelector('.se-documentTitle .se-text-paragraph, .se-documentTitle [contenteditable]');
      if (title) placeCaret(title, true);
    } else {
      pointerClick(anchor.querySelector('img') || anchor);
    }
    await sleep(250);
  }

  function execInBuffer(cmd, value = null) {
    const t = inputTarget();
    return t.ownerDocument.execCommand(cmd, false, value);
  }

  // 사진 아래 새 줄을 만드는 방법들 (어느 게 먹히는지 에디터마다 달라서 순서대로 시도)
  const LINE_STRATEGIES = [
    { name: 'Enter키', run: () => pressEnter() },
    { name: 'insertParagraph', run: () => execInBuffer('insertParagraph') },
    { name: 'insertLineBreak', run: () => execInBuffer('insertLineBreak') },
  ];
  let lastLineStrategy = null;
  let logHook = null;

  // 줄을 못 만들 때: 사진을 선택한 채로 글을 바로 넣어본다
  const DIRECT_STRATEGIES = [
    { name: 'paste이벤트', run: (text) => pasteText(text) },
    { name: 'insertText', run: (text) => execInBuffer('insertText', text) },
  ];

  async function insertDirectAfterImage(target, text) {
    const anchor = getImageComps()[target - 1];
    const probe = text.replace(/\s+/g, '').slice(0, 8);
    const tried = [];
    for (const s of DIRECT_STRATEGIES) {
      await selectAnchor(target, anchor);
      const lenBefore = totalTextLength();
      s.run(text);
      await sleep(500);
      const comps = getComponents();
      const next = comps[comps.indexOf(anchor) + 1];
      const ok = !!next && isTextComp(next) && next.textContent.replace(/\s+/g, '').includes(probe);
      tried.push(`${s.name}:${ok ? '성공' : '실패'}`);
      logHook?.(`바로 넣기 ${s.name} → ${ok ? '성공' : '실패'}`);
      if (ok) return s.name;
      // 엉뚱한 곳(사진 설명 등)에 들어갔으면 중복 입력을 막기 위해 멈춘다
      if (totalTextLength() !== lenBefore) {
        throw new Error(`이미지 ${target}: 글이 다른 곳에 들어갔어요 [${tried.join(', ')}]`);
      }
    }
    throw new Error(`이미지 ${target} 아래에 넣지 못했어요 [${tried.join(', ')}]`);
  }

  async function insertBlock(block) {
    let slot;
    try {
      slot = await getSlot(block.target);
    } catch (e) {
      if (block.target === 0) throw e;
      const how = await insertDirectAfterImage(block.target, block.text);
      return { how: '바로 넣기/' + how, changed: true };
    }
    const before = totalTextLength();
    // 빈 줄이면 그 자리에, 이미 글이 있으면 그 앞에 넣는다
    placeCaret(slot.para, slot.empty);
    await sleep(150);
    const how = pasteText(slot.empty ? block.text : block.text + '\n');
    await sleep(300);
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
            <button id="test">줄 만들기 테스트</button>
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
      let ready = false;
      try {
        const slot = await getSlot(b.target);
        placeCaret(slot.para, slot.empty);
        ready = true;
      } catch (_) {
        if (anchor) flash(anchor);
      }
      status(
        `(${semiIdx + 1}/${blocks.length}) 복사됨\n` +
          (ready
            ? '커서를 놓아뒀어요. 바로 Ctrl+V 하세요.'
            : `주황 테두리 사진을 클릭하고 Enter로 아래 줄을 만든 뒤 Ctrl+V 하세요.`)
      );
      semiIdx++;
    });

    $('test').addEventListener('click', async () => {
      const log = [];
      logHook = (m) => log.push('  ' + m);
      let result;
      try {
        const slot = await getSlot(1);
        result = `✓ 이미지 1 아래 줄 확보 (빈 줄: ${slot.empty})`;
      } catch (e) {
        result = `✗ ${e.message}`;
        try {
          const how = await insertDirectAfterImage(1, '붙여넣기 테스트');
          result += `\n✓ 바로 넣기 성공 (${how})`;
        } catch (e2) {
          result += `\n✗ ${e2.message}`;
        }
      }
      logHook = null;
      const report = `[줄 만들기 테스트 v0.3]\n${log.join('\n')}\n${result}\n` + diagnose();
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
