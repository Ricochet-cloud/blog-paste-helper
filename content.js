// 블로그 붙여넣기 도우미 v1.1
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

  // 글쓰기 화면에서만 패널을 띄운다 (글 보기 화면에도 .se-component가 있어서 구분이 필요)
  function editorReady() {
    const hasComponents = !!document.querySelector('.se-content, .se-components-wrap, ' + COMPONENT_SEL);
    const isEditor =
      /PostWriteForm|PostUpdateForm|postwrite|Redirect=Write/i.test(location.href) ||
      !!document.querySelector('iframe[id^="input_buffer"]');
    return hasComponents && isEditor;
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
    const HEAD = /^\s*\[\s*(맨\s*위|이미지\s*(\d+))([^\]]*)\]\s*$/;
    const blocks = [];
    let cur = null;
    for (const line of raw.replace(/\r/g, '').split('\n')) {
      const m = line.match(HEAD);
      if (m) {
        // [이미지 N 덧붙이기] → 이미 쓴 글 뒤에 이어 붙이기
        // [이미지 N 바꾸기] → 이미 쓴 글을 통째로 바꾸기 (반자동)
        const extra = m[3] || '';
        const mode = /덧붙/.test(extra) ? 'append' : /바꾸|교체/.test(extra) ? 'replace' : 'insert';
        cur = { target: m[2] ? parseInt(m[2], 10) : 0, mode, lines: [] };
        blocks.push(cur);
      } else if (cur) {
        cur.lines.push(line);
      }
    }
    return blocks
      .map((b) => ({ target: b.target, mode: b.mode, text: b.lines.join('\n').replace(/^\n+|\n+$/g, '') }))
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
    let target = inputTarget();
    // 패널 버튼을 누르면 포커스가 패널(DIV#blog-paste-helper)에 남는다.
    // 그대로 붙여넣으면 글이 에디터가 아니라 패널로 가서 사라지므로 에디터 입력 버퍼로 되돌린다.
    if (target.ownerDocument === document) {
      focusEditorInput();
      target = inputTarget();
    }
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

  // 요소 안 마지막 글자의 오른쪽 끝 좌표 (여러 줄 문단이어도 마지막 줄 끝을 누르도록)
  function textEndPoint(el) {
    const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let last = null;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.textContent.replace(/[​\s]/g, '') !== '') last = n;
    }
    if (!last) return null;
    const range = el.ownerDocument.createRange();
    range.selectNodeContents(last);
    const rects = range.getClientRects();
    const r = rects[rects.length - 1];
    return r ? { x: r.right - 1, y: r.top + r.height / 2 } : null;
  }

  function pointerClick(el, pos = 'center') {
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    const end = pos === 'end' ? textEndPoint(el) : null;
    const opts = {
      bubbles: true, cancelable: true, view: window,
      clientX: end ? end.x : pos === 'end' ? r.right - 2 : r.left + r.width / 2,
      clientY: end ? end.y : r.top + r.height / 2, button: 0,
    };
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      const Ctor = t.startsWith('pointer') ? PointerEvent : MouseEvent;
      el.dispatchEvent(new Ctor(t, opts));
    }
  }

  let logHook = null;

  const normalize = (s) => s.replace(/[​\s]+/g, '');
  const probeOf = (text) => normalize(text).slice(0, 8);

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
      // 첫 사진 위에 글 줄이 있으면 그 줄을 클릭하고 붙여넣기 (제목은 건드리지 않음)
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
  ];

  async function insertTop(text) {
    const imgs = getImageComps();
    if (!imgs.length) throw new Error('에디터에서 이미지를 못 찾았어요.');
    const tried = [];
    for (const s of TOP_STRATEGIES) {
      const ctx = s.available();
      if (!ctx) continue;
      await s.run(text, ctx);
      await sleep(500);
      const comps = getComponents();
      const between = comps.slice(1, comps.indexOf(getImageComps()[0]));
      const ok = between.some((c) => isTextComp(c) && normalize(c.textContent).includes(probeOf(text)));
      tried.push(`${s.name}:${ok ? '성공' : '실패'}`);
      logHook?.(`맨 위 ${s.name} → ${ok ? '성공' : '실패'}`);
      if (ok) return s.name;
    }
    throw new Error(
      tried.length
        ? `맨 위에 넣지 못했어요 [${tried.join(', ')}]`
        : '첫 사진 위에 빈 줄이 없어요. 사진을 올리기 전에 본문에서 Enter를 한 번 누르고 둘째 줄에서 사진을 올려주세요.'
    );
  }

  // 사진 N 다음부터 다음 사진 전까지의 글 컴포넌트들
  function textCompsAfterImage(target) {
    const imgs = getImageComps();
    const anchor = imgs[target - 1];
    if (!anchor) return null;
    const comps = getComponents();
    const out = [];
    for (let i = comps.indexOf(anchor) + 1; i < comps.length; i++) {
      if (isImageComp(comps[i])) break;
      if (isTextComp(comps[i])) out.push(comps[i]);
    }
    return out;
  }

  // 바꾸기 대상: 사진 N 다음부터 다음 사진 전까지의 모든 컴포넌트 (글, 인용구, 구분선 포함)
  // target 0이면 제목과 첫 사진 사이
  function compsToReplace(target) {
    const comps = getComponents();
    const imgs = getImageComps();
    let start;
    if (target === 0) start = comps.findIndex((c) => !c.classList.contains('se-documentTitle'));
    else {
      if (!imgs[target - 1]) return null;
      start = comps.indexOf(imgs[target - 1]) + 1;
    }
    const out = [];
    for (let i = Math.max(start, 0); i < comps.length; i++) {
      if (isImageComp(comps[i])) break;
      if (comps[i].classList.contains('se-documentTitle')) continue;
      if (isTextComp(comps[i]) && isEmptyText(comps[i])) continue;
      out.push(comps[i]);
    }
    return out;
  }

  const hasTextAfterImage = (target) => (textCompsAfterImage(target) || []).some((c) => !isEmptyText(c));

  // 사진 N 아래에 이미 쓴 글의 끝에 이어 붙인다 (실험 기능)
  async function appendAfterImage(target, text) {
    const filled = (textCompsAfterImage(target) || []).filter((c) => !isEmptyText(c));
    if (!filled.length) return insertAfterImage(target, text); // 쓴 글이 없으면 일반 넣기
    const last = filled[filled.length - 1];
    const paras = last.querySelectorAll('.se-text-paragraph');
    const para = paras[paras.length - 1] || last;
    pointerClick(para, 'end');
    await sleep(250);
    pasteText('\n' + text);
    await sleep(500);
    const ok = (textCompsAfterImage(target) || []).some((c) => normalize(c.textContent).includes(probeOf(text)));
    if (!ok) throw new Error(`이미지 ${target}: 덧붙이기가 확인이 안 돼요. 화면을 확인해 주세요.`);
    return 'append';
  }

  async function insertBlock(block) {
    const before = totalTextLength();
    let how;
    if (block.target === 0) how = await insertTop(block.text);
    else if (block.mode === 'append') how = await appendAfterImage(block.target, block.text);
    else if (hasTextAfterImage(block.target)) {
      // 이미 글이 있는 사진에 또 넣으면 앞쪽에 끼어들어 중복처럼 보인다
      const e = new Error('이미 글이 있어서 건너뛰었어요 (이어 쓰려면 [이미지 N 덧붙이기])');
      e.skipped = true;
      throw e;
    } else how = await insertAfterImage(block.target, block.text);
    return { how, changed: totalTextLength() !== before };
  }

  // ---------- 작성 중인 글 → Claude용 텍스트 ----------

  // 에디터 안내 문구(placeholder)를 뺀 복사본
  function withoutPlaceholders(el) {
    const k = el.cloneNode(true);
    k.querySelectorAll('[class*="placeholder"]').forEach((x) => x.remove());
    return k;
  }

  const CAPTION_PLACEHOLDER = /^사진\s*설명을\s*입력하세요\.?$/;

  function draftToText() {
    const conv = window.__blogPasteHelperConvert;
    const clean = conv ? conv.clean : (t) => (t || '').replace(/[\u200B\u00A0]/g, ' ').trim();
    const titleEl = document.querySelector('.se-documentTitle .se-text-paragraph');
    const title = titleEl ? clean(withoutPlaceholders(titleEl).textContent) : '';

    const blocks = [{ head: '[맨 위]', lines: [] }];
    let n = 0;
    for (const comp of getComponents()) {
      if (comp.classList.contains('se-documentTitle')) continue;
      if (isImageComp(comp)) {
        n += 1;
        const imgs = comp.querySelectorAll('img').length;
        const capEl = comp.querySelector('.se-caption');
        const cap = capEl ? clean(withoutPlaceholders(capEl).textContent) : '';
        blocks.push({
          head: `[이미지 ${n}${imgs > 1 ? ` — ${imgs}장 묶음` : ''}]`,
          lines: cap && !CAPTION_PLACEHOLDER.test(cap) ? [`(사진 설명) ${cap}`] : [],
          img: n,
        });
        continue;
      }
      const k = withoutPlaceholders(comp);
      const lines = conv ? conv.componentLines(k, { photo: 0 }) : [clean(k.textContent)];
      for (const l of lines) blocks[blocks.length - 1].lines.push(l);
    }

    const empty = [];
    const body = blocks
      .map((b) => {
        const lines = b.lines.filter((l, i, a) => !(l === '' && (i === 0 || a[i - 1] === '')));
        while (lines.length && lines[lines.length - 1] === '') lines.pop();
        const hasText = lines.some((l) => l && !l.startsWith('(사진 설명)'));
        if (!hasText && b.img) empty.push(b.img);
        if (!lines.length && !b.img) return null; // 비어 있는 [맨 위]는 뺀다
        return [b.head, ...(hasText ? lines : [...lines, '(아직 글 없음)'])].join('\n');
      })
      .filter(Boolean)
      .join('\n\n');

    return [
      `[작성 중인 글] 제목: ${title || '(제목 없음)'}`,
      `사진 ${n}개 묶음 · 글 없는 사진: ${empty.length ? empty.join(', ') : '없음'}`,
      '---',
      body,
      '---',
      '요청: (아직 글 없음) 사진의 블록만 [이미지 N] 형식으로 채워주세요. 이미 쓴 사진에 보충할 문장은 [이미지 N 덧붙이기] 블록으로,',
      '고칠 문장은 블록 밖에 "사진 N: 원래 → 수정" 목록으로 주세요.',
    ].join('\n') + '\n';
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

  function flash(el, ms = 2500) {
    const list = Array.isArray(el) ? el : [el];
    if (!list.length) return;
    for (const e of list) {
      const prev = e.style.outline;
      e.style.outline = '3px solid #e8590c';
      setTimeout(() => (e.style.outline = prev), ms);
    }
    list[0].scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  // ---------- 진단 ----------

  function diagnose() {
    const comps = getComponents();
    const lines = [
      `URL: ${location.href}`,
      `컴포넌트 수: ${comps.length}, 이미지로 인식: ${getImageComps().length}`,
      `activeElement: ${describe(document.activeElement)} → 입력 대상: ${describe(inputTarget())}`,
    ];
    // 패널을 눌러서 진단하면 포커스가 패널에 있으니, 에디터로 되돌렸을 때 대상도 같이 적는다
    focusEditorInput();
    lines.push(`에디터 포커스 후 입력 대상: ${describe(inputTarget())}`, '---');
    comps.forEach((c, i) => {
      const imgCount = c.querySelectorAll('img').length;
      const text = c.textContent.replace(/[​\s]+/g, ' ').trim().slice(0, 30);
      const tag = isImageComp(c) ? '[IMG]' : isTextComp(c) ? '[TXT]' : '[ ? ]';
      lines.push(`${i} ${tag} class="${c.className}" img=${imgCount} text="${text}"`);
    });
    return lines.join('\n');
  }

  // ---------- 패널 UI ----------

  // ---------- 사진 모음 (옆에 모아두고 눌러서 넣기) ----------

  // 에디터 입력 버퍼(iframe)에 다시 포커스를 준다. 패널을 누르면 포커스가 빠지기 때문.
  function focusEditorInput() {
    const ifr = document.querySelector('iframe[id^="input_buffer"]');
    if (!ifr) return false;
    try {
      ifr.contentWindow.focus();
      return true;
    } catch (_) {
      return false;
    }
  }

  // 사진 파일을 붙여넣기 이벤트로 에디터 커서 위치에 넣는다
  async function pasteImageFile(file) {
    const before = getImageComps().length;
    focusEditorInput();
    await sleep(100);
    const target = inputTarget();
    const win = target.ownerDocument.defaultView;
    const dt = new win.DataTransfer();
    dt.items.add(file);
    target.dispatchEvent(new win.ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    // 업로드에 시간이 걸려서 최대 10초 기다린다
    for (let i = 0; i < 20; i++) {
      await sleep(500);
      if (getImageComps().length > before) return true;
    }
    return false;
  }

  // 붙여넣기 이벤트가 안 먹힐 때: 클립보드에 사진을 복사해서 사용자가 Ctrl+V
  async function copyImageFile(file) {
    let blob = file;
    if (file.type !== 'image/png') {
      const bmp = await createImageBitmap(file);
      const canvas = new OffscreenCanvas(bmp.width, bmp.height);
      canvas.getContext('2d').drawImage(bmp, 0, 0);
      blob = await canvas.convertToBlob({ type: 'image/png' });
    }
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
  }

  // 사진 정리: 긴 변 줄이기 + 다시 저장(위치정보 등 촬영 정보 제거) + 선택형 서명
  const PHOTO_OPTS_KEY = 'blogPasteHelper.photoOpts';
  function loadPhotoOpts() {
    const def = { clean: true, sign: false, signText: 'Ricochet', maxSide: 2000 };
    try { return { ...def, ...JSON.parse(localStorage.getItem(PHOTO_OPTS_KEY) || '{}') }; } catch (_) { return def; }
  }
  function savePhotoOpts(o) {
    try { localStorage.setItem(PHOTO_OPTS_KEY, JSON.stringify(o)); } catch (_) {}
  }

  async function processImage(file, opts) {
    if (!opts.clean && !opts.sign) return file; // 아무것도 안 켜면 원본 그대로
    const bmp = await createImageBitmap(file); // 사진 회전 정보는 반영해서 그린다
    let w = bmp.width, h = bmp.height;
    if (opts.clean && Math.max(w, h) > opts.maxSide) {
      const r = opts.maxSide / Math.max(w, h);
      w = Math.round(w * r);
      h = Math.round(h * r);
    }
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // 투명 PNG도 JPEG로 저장하므로 흰 배경
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    if (opts.sign && opts.signText.trim()) {
      const size = Math.max(14, Math.round(Math.min(w, h) * 0.035));
      ctx.font = `bold ${size}px sans-serif`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.shadowColor = 'rgba(0,0,0,.45)';
      ctx.shadowBlur = size * 0.25;
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      ctx.fillText(opts.signText.trim(), w - size * 0.8, h - size * 0.6);
    }
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
    const name = file.name.replace(/\.[^.]+$/, '') + '.jpg';
    return new File([blob], name, { type: 'image/jpeg', lastModified: file.lastModified });
  }

  // 패널의 "사진 모음" 탭 안에 사진 목록을 만든다
  function buildTray(container, onCount) {
    container.innerHTML = `
      <div class="tbar">
        <button data-r="pick">📂 사진 불러오기</button>
        <select data-r="sort" title="정렬"><option value="name">이름순</option><option value="time">시간순</option></select>
      </div>
      <div class="topts">
        <label><input type="checkbox" data-r="clean"> 크기 줄이기 · 위치정보 지우기</label>
        <label><input type="checkbox" data-r="sign"> 서명 넣기 <input type="text" data-r="signText" maxlength="30"></label>
      </div>
      <div class="tlist" data-r="list"></div>
      <div class="ttip" data-r="tip">에디터에서 넣을 자리를 클릭한 뒤 사진을 누르세요</div>
      <input type="file" data-r="file" accept="image/*" multiple hidden>`;
    const q = (r) => container.querySelector(`[data-r="${r}"]`);
    let photos = []; // { file, url, used }
    const tip = (m) => (q('tip').textContent = m);

    const opts = loadPhotoOpts();
    q('clean').checked = opts.clean;
    q('sign').checked = opts.sign;
    q('signText').value = opts.signText;
    q('signText').disabled = !opts.sign;
    const syncOpts = () => {
      opts.clean = q('clean').checked;
      opts.sign = q('sign').checked;
      opts.signText = q('signText').value || 'Ricochet';
      q('signText').disabled = !opts.sign;
      savePhotoOpts(opts);
    };
    for (const r of ['clean', 'sign']) q(r).addEventListener('change', syncOpts);
    q('signText').addEventListener('input', syncOpts);
    for (const t of ['keydown', 'keyup', 'keypress', 'input']) q('signText').addEventListener(t, (e) => e.stopPropagation());

    function sortPhotos() {
      const by = q('sort').value;
      photos.sort((a, b) =>
        by === 'time'
          ? a.file.lastModified - b.file.lastModified
          : a.file.name.localeCompare(b.file.name, undefined, { numeric: true })
      );
    }

    function render() {
      const list = q('list');
      list.innerHTML = '';
      onCount?.(photos.length);
      if (!photos.length) {
        list.innerHTML = '<div class="tempty">사진을 여기로 끌어다 놓거나<br>[사진 불러오기]를 누르세요</div>';
        return;
      }
      photos.forEach((p, i) => {
        const el = document.createElement('div');
        el.className = 'th' + (p.used ? ' used' : '');
        el.title = p.file.name;
        el.innerHTML = `<img src="${p.url}"><span class="no">${i + 1}</span>`;
        el.addEventListener('click', () => insert(p, el, i + 1));
        list.appendChild(el);
      });
    }

    function addFiles(files) {
      const imgs = [...files].filter((f) => f.type.startsWith('image/'));
      for (const f of imgs) photos.push({ file: f, url: URL.createObjectURL(f), used: false });
      sortPhotos();
      render();
      tip(`${photos.length}장 모았어요. 에디터에서 넣을 자리를 클릭한 뒤 사진을 누르세요`);
    }

    async function insert(p, el, no) {
      el.classList.add('busy');
      tip(`${no}번 사진을 넣는 중…`);
      let ok = false;
      let file = p.file;
      try {
        file = await processImage(p.file, opts);
      } catch (_) {
        file = p.file; // 정리에 실패하면 원본으로
      }
      try {
        ok = await pasteImageFile(file);
      } catch (_) {}
      el.classList.remove('busy');
      if (ok) {
        p.used = true;
        el.classList.add('used');
        tip(`✓ ${no}번 사진을 넣었어요`);
        return;
      }
      try {
        await copyImageFile(file);
        p.used = true;
        el.classList.add('used');
        tip(`📋 ${no}번 사진을 복사했어요. 넣을 자리를 클릭하고 Ctrl+V 하세요`);
      } catch (e) {
        tip(`✗ ${no}번 사진을 넣지 못했어요 (${e.message})`);
      }
    }

    q('pick').addEventListener('click', () => q('file').click());
    q('file').addEventListener('change', (e) => {
      addFiles(e.target.files);
      e.target.value = '';
    });
    q('sort').addEventListener('change', () => {
      sortPhotos();
      render();
    });

    // 끌어다 놓기 (에디터가 파일을 가로채 바로 올리지 않도록 전파를 막는다)
    for (const t of ['dragenter', 'dragover']) {
      container.addEventListener(t, (e) => {
        e.preventDefault();
        e.stopPropagation();
        q('list').classList.add('over');
      });
    }
    container.addEventListener('dragleave', () => q('list').classList.remove('over'));
    container.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      q('list').classList.remove('over');
      addFiles(e.dataTransfer.files);
    });

    render();
  }

  function buildPanel() {
    const host = document.createElement('div');
    host.id = 'blog-paste-helper';
    host.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        *{box-sizing:border-box}
        .box{width:330px;background:#fffdf7;border:1px solid #c9b99a;border-radius:12px;
             box-shadow:0 6px 20px rgba(0,0,0,.2);font:13px/1.5 sans-serif;color:#222;overflow:hidden}
        .hd{display:flex;justify-content:space-between;align-items:center;padding:8px 12px;background:#5c4630;color:#fff}
        .hd b{font-size:14px}
        .icon{background:none;border:1px solid rgba(255,255,255,.5);color:#fff;border-radius:50%;
              width:24px;height:24px;margin-left:6px;cursor:pointer;font-size:12px;padding:0}
        .help{background:#f3ead9;padding:10px 12px;font-size:12px;border-bottom:1px solid #e3d6bd}
        .help ol{margin:0;padding-left:18px}
        .bd{padding:12px}
        .step{font-weight:bold;margin-bottom:4px;color:#5c4630}
        textarea{width:100%;height:120px;font:12px monospace;border:2px dashed #c9b99a;border-radius:8px;
                 padding:8px;resize:vertical;background:#fff}
        textarea:focus{outline:none;border-style:solid;border-color:#5c4630}
        textarea::placeholder{color:#b5a98f;font:13px sans-serif}
        .check{margin:6px 0 10px;padding:6px 8px;border-radius:6px;background:#f5f1e8;font-size:12px;white-space:pre-wrap}
        .check.ok{background:#e8f3e4;color:#2f5d2a}
        .check.warn{background:#fdf0e0;color:#8a4b0f}
        button.sub{width:100%;margin-bottom:10px;padding:7px;border:1px dashed #5c4630;border-radius:8px;background:#fff;
                   color:#5c4630;font-size:12px;font-weight:bold;cursor:pointer}
        button.main{width:100%;padding:10px;border:none;border-radius:8px;background:#5c4630;color:#fff;
                    font-size:14px;font-weight:bold;cursor:pointer}
        button.main:disabled{background:#cfc5b4;cursor:default}
        .result{margin-top:8px;font-size:12px;white-space:pre-wrap}
        .semi{margin-top:10px;padding:10px;border:1px solid #e8590c;border-radius:8px;background:#fff6ef}
        .semi button{width:100%;margin-top:6px;padding:8px;border:1px solid #e8590c;background:#fff;
                     border-radius:6px;cursor:pointer;font-weight:bold;color:#c24a08}
        details{margin-top:12px;font-size:12px;color:#777}
        summary{cursor:pointer}
        .tools{display:flex;gap:6px;margin-top:6px}
        .tools button{flex:1;padding:5px;border:1px solid #c9b99a;background:#fff;border-radius:6px;cursor:pointer;font-size:11px}
        .fab{padding:10px 14px;background:#5c4630;color:#fff;border-radius:22px;cursor:pointer;
             box-shadow:0 4px 12px rgba(0,0,0,.25);font:bold 13px sans-serif}
        .tabs{display:flex;border-bottom:1px solid #e3d6bd;background:#f8f2e6}
        .tab{flex:1;padding:8px 4px;border:none;background:none;cursor:pointer;font-size:13px;color:#8a7b62;border-bottom:3px solid transparent}
        .tab.on{color:#5c4630;font-weight:bold;border-bottom-color:#5c4630;background:#fffdf7}
        .tbar{display:flex;gap:6px;padding:10px 12px 6px}
        .tbar button{flex:2;padding:6px;border:1px solid #5c4630;border-radius:6px;background:#fff;cursor:pointer;font-size:12px}
        .tbar select{flex:1;padding:4px;border:1px solid #c9b99a;border-radius:6px;font-size:12px}
        .topts{display:flex;flex-direction:column;gap:3px;padding:0 12px 4px;font-size:11px;color:#5c4630}
        .topts label{display:flex;align-items:center;gap:4px;cursor:pointer}
        .topts input[type=text]{flex:1;min-width:0;font-size:11px;padding:1px 4px;border:1px solid #c9b99a;border-radius:4px}
        .topts input[type=text]:disabled{background:#f1ece2;color:#aaa}
        .tlist{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:6px 12px;max-height:min(46vh,420px);min-height:120px;overflow-y:auto;align-content:start}
        .tlist.over{background:#f3ead9}
        .tempty{grid-column:1/-1;color:#9a8f7a;text-align:center;padding:30px 0;font-size:12px}
        .th{position:relative;border-radius:6px;overflow:hidden;cursor:pointer;border:2px solid transparent;aspect-ratio:1}
        .th:hover{border-color:#e8590c}
        .th img{display:block;width:100%;height:100%;object-fit:cover}
        .no{position:absolute;left:3px;top:3px;background:#5c4630;color:#fff;border-radius:9px;padding:0 6px;font-size:11px;font-weight:bold}
        .th.used img{opacity:.35}
        .th.used::after{content:'✓ 넣음';position:absolute;left:0;right:0;bottom:0;background:#2f5d2a;color:#fff;text-align:center;font-size:10px}
        .th.busy::after{content:'넣는 중…';position:absolute;left:0;right:0;bottom:0;background:#e8590c;color:#fff;text-align:center;font-size:10px}
        .ttip{margin:4px 12px 12px;padding:6px 8px;background:#f3ead9;border-radius:6px;font-size:11px;color:#5c4630}
        .hidden{display:none}
      </style>
      <div class="fab hidden" id="fab">📝 붙여넣기 도우미</div>
      <div class="box" id="box">
        <div class="hd">
          <b>📝 붙여넣기 도우미</b>
          <span><button class="icon" id="helpBtn" title="사용법">?</button><button class="icon" id="minBtn" title="접기">—</button></span>
        </div>
        <div class="tabs">
          <button class="tab on" id="tabTextBtn">✏️ 글 넣기</button>
          <button class="tab" id="tabPhotoBtn">🖼 사진 모음</button>
        </div>
        <div class="hidden" id="tabPhoto"></div>
        <div id="tabText">
        <div class="help hidden" id="help">
          <ol>
            <li>본문에서 Enter 한 번 → 둘째 줄에서 사진을 <b>전부</b> 올려요</li>
            <li>Claude가 준 초안을 아래 칸에 붙여넣어요</li>
            <li><b>글 넣기</b>를 누르면 사진마다 아래에 글이 들어가요</li>
            <li>🖼 사진 모음 탭: 사진을 모아두고 눌러서 하나씩 넣기</li>
            <li>쓰다 만 글은 <b>작성 중인 글 Claude용 복사</b> → Claude가 빈 곳만 채워줘요 (이미 글 있는 사진은 건너뜀)</li>
          </ol>
        </div>
        <div class="bd">
          <button class="sub" id="grab" title="지금 쓰고 있는 글을 사진 위치와 함께 복사해요">📋 작성 중인 글 Claude용 복사</button>
          <div class="step">① Claude 초안 붙여넣기</div>
          <textarea id="in" placeholder="여기를 클릭하고 Ctrl+V"></textarea>
          <div class="check" id="check">초안을 붙여넣으면 여기서 바로 확인해줘요.</div>
          <button class="main" id="auto" disabled>② 글 넣기</button>
          <div class="result" id="result"></div>
          <div class="semi hidden" id="semi">
            <div id="semiMsg"></div>
            <button id="next">다음 블록 준비하기</button>
          </div>
          <details>
            <summary>문제 해결</summary>
            <div class="tools">
              <button id="clear">입력 비우기</button>
              <button id="test">맨 위 테스트</button>
              <button id="diag">진단 복사</button>
            </div>
          </details>
        </div>
        </div>
      </div>`;
    document.body.appendChild(host);

    const $ = (id) => root.getElementById(id);
    const input = $('in');
    let pending = [];
    let doneText = null;

    // 에디터가 패널 입력 키를 가로채지 않도록
    for (const t of ['keydown', 'keyup', 'keypress', 'paste', 'input']) {
      input.addEventListener(t, (e) => e.stopPropagation());
    }

    // 접기 / 펼치기 (상태 기억)
    const setMin = (min) => {
      $('box').classList.toggle('hidden', min);
      $('fab').classList.toggle('hidden', !min);
      try { localStorage.setItem('blogPasteHelper.min', min ? '1' : ''); } catch (_) {}
    };
    $('minBtn').addEventListener('click', () => setMin(true));
    const showTab = (photo) => {
      $('tabPhoto').classList.toggle('hidden', !photo);
      $('tabText').classList.toggle('hidden', photo);
      $('tabPhotoBtn').classList.toggle('on', photo);
      $('tabTextBtn').classList.toggle('on', !photo);
    };
    $('tabTextBtn').addEventListener('click', () => showTab(false));
    $('tabPhotoBtn').addEventListener('click', () => showTab(true));
    buildTray($('tabPhoto'), (n) => ($('tabPhotoBtn').textContent = n ? `🖼 사진 모음 (${n})` : '🖼 사진 모음'));
    $('fab').addEventListener('click', () => setMin(false));
    $('helpBtn').addEventListener('click', () => {
      $('help').classList.toggle('hidden');
      try { localStorage.setItem('blogPasteHelper.seenHelp', '1'); } catch (_) {}
    });
    try {
      if (localStorage.getItem('blogPasteHelper.min')) setMin(true);
      if (!localStorage.getItem('blogPasteHelper.seenHelp')) $('help').classList.remove('hidden'); // 처음엔 사용법을 펼쳐서 보여줌
    } catch (_) {}

    const labelOf = (b) => {
      if (b.target === 0) return b.mode === 'replace' ? '맨 위 바꾸기' : '맨 위';
      return `사진 ${b.target} ${b.mode === 'append' ? '덧붙이기' : b.mode === 'replace' ? '바꾸기' : '아래'}`;
    };

    // 입력과 에디터 상태를 실시간으로 확인
    function refresh() {
      const raw = input.value;
      const blocks = parseBlocks(raw);
      const imgs = getImageComps();
      const check = $('check');
      const btn = $('auto');
      check.className = 'check';

      if (!raw.trim()) {
        check.textContent = '초안을 붙여넣으면 여기서 바로 확인해줘요.';
        btn.disabled = true;
        btn.textContent = '② 글 넣기';
        return;
      }
      if (!blocks.length) {
        check.className = 'check warn';
        check.textContent = '⚠ [이미지 1] 같은 표시가 없어요. Claude가 준 초안을 그대로 붙여넣어 주세요.';
        btn.disabled = true;
        return;
      }

      const warns = [];
      const maxT = Math.max(0, ...blocks.map((b) => b.target));
      if (!imgs.length) warns.push('에디터에 사진이 없어요. 사진을 먼저 올려주세요.');
      else if (maxT > imgs.length) warns.push(`사진 ${maxT}장이 필요한데 ${imgs.length}장만 올라가 있어요.`);
      if (blocks.some((b) => b.target === 0) && imgs.length) {
        const comps = getComponents();
        const prev = comps[comps.indexOf(imgs[0]) - 1];
        if (!prev || !isTextComp(prev)) warns.push('첫 사진 위에 빈 줄이 없어서 [맨 위] 글은 직접 넣어야 해요.');
      }

      check.className = warns.length ? 'check warn' : 'check ok';
      check.textContent =
        `글 블록 ${blocks.length}개 · 에디터 사진 ${imgs.length}장` +
        (warns.length ? '\n⚠ ' + warns.join('\n⚠ ') : '\n✓ 준비 완료');

      if (doneText === raw) {
        btn.disabled = true;
        btn.textContent = '✓ 넣기 완료';
      } else {
        btn.disabled = !imgs.length;
        btn.textContent = '② 글 넣기';
      }
    }
    input.addEventListener('input', () => {
      pending = [];
      $('semi').classList.add('hidden');
      $('result').textContent = '';
      refresh();
    });
    setInterval(refresh, 2000); // 사진을 더 올리는 중이어도 따라가도록

    function showSemi() {
      if (!pending.length) {
        $('semi').classList.add('hidden');
        return;
      }
      $('semi').classList.remove('hidden');
      const rep = pending.filter((b) => b.mode === 'replace').length;
      $('semiMsg').textContent =
        `남은 글 ${pending.length}개${rep ? `(바꾸기 ${rep}개 포함)` : ''}는 하나씩 넣어요. 아래 버튼을 누르면 글을 복사하고 자리를 알려줘요.`;
      $('next').textContent = '다음 블록 준비하기';
    }

    $('auto').addEventListener('click', async () => {
      const raw = input.value;
      const blocks = parseBlocks(raw).sort((a, b) => b.target - a.target);
      if (!blocks.length) return;
      const btn = $('auto');
      btn.disabled = true;
      const lines = [];
      const failed = [];
      const manual = [];
      let skipped = 0;
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        if (b.mode === 'replace') {
          // 이미 있는 글을 지우는 건 자동으로 하면 위험해서 반자동으로 넘긴다
          lines.push(`↻ ${labelOf(b)} — 아래 주황 상자에서 직접 바꾸기`);
          manual.push(b);
          continue;
        }
        btn.textContent = `넣는 중… (${i + 1}/${blocks.length})`;
        try {
          await insertBlock(b);
          lines.push(`✓ ${labelOf(b)}`);
        } catch (e) {
          if (e.skipped) {
            lines.push(`− ${labelOf(b)} — ${e.message}`);
            skipped++;
          } else {
            lines.push(`✗ ${labelOf(b)} — ${e.message}`);
            failed.push(b);
          }
        }
        await sleep(300);
      }
      doneText = raw;
      pending = [...failed, ...manual].sort((a, b) => a.target - b.target);
      lines.reverse();
      const autoDone = blocks.length - failed.length - skipped - manual.length;
      $('result').textContent =
        (pending.length
          ? `${autoDone}개 넣음, ${pending.length}개 남음${manual.length ? `(바꾸기 ${manual.length}개)` : ''}${skipped ? `, ${skipped}개 건너뜀` : ''}\n`
          : `🎉 다 넣었어요!${skipped ? ` (${skipped}개는 이미 글이 있어서 건너뜀)` : ''} 서식 표시([인용구] 등)만 정리하고 발행하세요.\n`) +
        lines.join('\n');
      showSemi();
      refresh();
    });

    $('next').addEventListener('click', async () => {
      if (!pending.length) return showSemi();
      const b = pending.shift();
      const imgs = getImageComps();
      await copyText(b.text);
      let msg;
      const old = b.mode === 'replace' ? compsToReplace(b.target) : null;
      if (old && old.length) {
        flash(old, 6000);
        msg =
          `📋 [${labelOf(b)}] 새 글을 복사했어요.\n` +
          `주황 테두리 글을 처음부터 끝까지 드래그해서 선택하고 Ctrl+V 하세요.\n` +
          `(인용구·구분선도 같이 선택돼요. 새 글의 [인용구] 표시로 다시 만들면 돼요)`;
      } else if (b.target === 0) {
        if (imgs[0]) flash(imgs[0]);
        msg = `📋 [맨 위] 글을 복사했어요.\n주황 테두리 첫 사진 위 줄을 클릭하고 Ctrl+V 하세요.`;
      } else if (imgs[b.target - 1] && b.mode === 'append') {
        flash(imgs[b.target - 1]);
        msg = `📋 [사진 ${b.target} 덧붙이기] 글을 복사했어요.\n주황 테두리 사진 아래 글의 끝을 클릭하고 Enter → Ctrl+V 하세요.`;
      } else if (imgs[b.target - 1]) {
        // 바꾸기인데 원래 글이 없으면 일반 넣기와 같다
        const anchor = imgs[b.target - 1];
        pointerClick(anchor.querySelector('img') || anchor);
        flash(anchor);
        msg = `📋 [사진 ${b.target} 아래] 글을 복사했어요.\n사진을 선택해뒀으니 바로 Ctrl+V 하세요.`;
      } else {
        msg = `사진 ${b.target}이(가) 없어요. 사진을 더 올린 뒤 다시 눌러주세요.`;
        pending.unshift(b);
      }
      $('semiMsg').textContent = msg + (pending.length ? `\n(남은 글 ${pending.length}개)` : '\n이게 마지막이에요!');
      $('next').textContent = pending.length ? '붙여넣었어요 → 다음 블록' : '완료';
    });

    $('grab').addEventListener('click', async () => {
      try {
        const text = draftToText();
        const ok = await copyText(text);
        const empty = (text.match(/글 없는 사진: (.+)/) || [])[1] || '';
        $('result').textContent = ok
          ? `📋 작성 중인 글을 복사했어요. Claude한테 붙여넣고 "보충해줘"라고 하세요.\n글 없는 사진: ${empty}`
          : '복사하지 못했어요.';
      } catch (e) {
        $('result').textContent = '가져오지 못했어요: ' + e.message;
      }
    });

    $('clear').addEventListener('click', () => {
      input.value = '';
      doneText = null;
      pending = [];
      $('semi').classList.add('hidden');
      $('result').textContent = '';
      refresh();
    });

    $('test').addEventListener('click', async () => {
      const log = [];
      logHook = (m) => log.push('  ' + m);
      let result;
      try {
        const how = await insertTop('맨 위 테스트');
        result = `✓ 맨 위 넣기 성공 (${how})`;
      } catch (e) {
        result = `✗ ${e.message}`;
      }
      logHook = null;
      const report = `[맨 위 테스트 v1.1]\n${log.join('\n')}\n${result}\n` + diagnose();
      await copyText(report);
      $('result').textContent = result + '\n(결과를 복사했어요. 문제가 있으면 Claude한테 붙여넣어 주세요.)';
    });

    $('diag').addEventListener('click', async () => {
      await copyText(diagnose());
      $('result').textContent = '진단 결과를 복사했어요. Claude한테 붙여넣어 주세요.';
    });

    refresh();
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
