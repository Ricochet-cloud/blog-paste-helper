// 블로그 붙여넣기 도우미 — 글 보기 화면: "Claude용 복사"
// 네이버 블로그 글(스마트에디터 ONE 뷰어)을 서식 표시가 들어간 텍스트로 바꿔 클립보드에 복사한다.
// 인용구·빨간 글씨·사진 위치처럼 일반 복사로는 사라지는 정보를 [표시]로 남긴다.

(() => {
  if (window.__blogPasteHelperViewerLoaded) return;
  window.__blogPasteHelperViewerLoaded = true;

  const QUOTE_STYLES = {
    'quotation_line': '버티컬',
    'default': '따옴표',
    'quotation_bubble': '말풍선',
    'quotation_underline': '밑줄',
    'quotation_postit': '포스트잇',
    'quotation_corner': '프레임',
  };

  const isEditorPage = () =>
    /PostWriteForm|PostUpdateForm|postwrite|Redirect=Write/i.test(location.href) ||
    !!document.querySelector('iframe[id^="input_buffer"]');

  const mainContainer = () => document.querySelector('.se-main-container');

  const clean = (s) => (s || '').replace(/​/g, '').replace(/ /g, ' ').replace(/[ \t]+\n/g, '\n').trim();

  // ---------- 글자색 ----------

  function parseColor(str) {
    if (!str) return null;
    let m = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
    if (m) return [+m[1], +m[2], +m[3]];
    m = str.match(/#([0-9a-f]{6})\b/i);
    if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
    m = str.match(/#([0-9a-f]{3})\b/i);
    if (m) return [...m[1]].map((c) => parseInt(c + c, 16));
    return null;
  }

  // 검정·회색 계열(본문 기본색)은 무시하고, 눈에 띄는 색만 표시한다
  function colorName(rgb) {
    if (!rgb) return null;
    const [r, g, b] = rgb;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    if (max - min < 40) return null; // 무채색
    if (r > 170 && g < 110 && b < 110) return '빨간글씨';
    if (b > 150 && r < 120) return '파란글씨';
    if (g > 130 && r < 120 && b < 140) return '초록글씨';
    if (r > 180 && g > 110 && b < 90) return '주황글씨';
    return '색글씨';
  }

  function spanColor(el) {
    const own = el.getAttribute && el.getAttribute('style');
    const c = parseColor(own && own.match(/(?:^|;)\s*color\s*:\s*([^;]+)/i)?.[1]);
    if (c) return colorName(c);
    const cls = [...(el.classList || [])].find((x) => /^se-fc?-?[0-9a-f]{6}$|color/i.test(x));
    if (cls) {
      const hex = cls.match(/[0-9a-f]{6}/i);
      if (hex) return colorName(parseColor('#' + hex[0]));
    }
    return null;
  }

  // 문단 하나: 색 있는 부분을 표시. 문단 전체가 한 색이면 줄 앞에, 일부면 [빨간글씨: …]
  function paragraphText(p) {
    const parts = [];
    const walk = (node, inherited) => {
      if (node.nodeType === Node.TEXT_NODE) {
        parts.push({ text: node.textContent, color: inherited });
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      if (node.tagName === 'BR') {
        parts.push({ text: '\n', color: null });
        return;
      }
      const color = spanColor(node) || inherited;
      node.childNodes.forEach((ch) => walk(ch, color));
    };
    walk(p, null);

    const full = clean(parts.map((x) => x.text).join(''));
    if (!full) return '';
    const colored = parts.filter((x) => x.color && clean(x.text));
    if (!colored.length) return full;
    const colors = new Set(colored.map((x) => x.color));
    const coloredText = clean(colored.map((x) => x.text).join(''));
    if (colors.size === 1 && coloredText === full) return `[${[...colors][0]}] ${full}`;

    // 일부만 색이 있을 때: 같은 색이 이어진 구간을 묶어서 표시
    let out = '';
    let run = null;
    const flush = () => {
      if (!run) return;
      out += run.color && clean(run.text) ? `[${run.color}: ${run.text.trim()}]` : run.text;
      run = null;
    };
    for (const x of parts) {
      if (run && run.color === x.color) run.text += x.text;
      else {
        flush();
        run = { color: x.color, text: x.text };
      }
    }
    flush();
    return clean(out);
  }

  // ---------- 컴포넌트별 변환 ----------

  function quoteStyle(comp) {
    for (const c of comp.classList) {
      const m = c.match(/^se-l-(.+)$/);
      if (m && QUOTE_STYLES[m[1]]) return QUOTE_STYLES[m[1]];
    }
    return '기타';
  }

  function componentLines(comp, state) {
    const cls = [...comp.classList];
    const has = (name) => cls.includes(name);
    const text = () => clean(comp.innerText);

    if (has('se-text')) {
      const paras = [...comp.querySelectorAll('.se-text-paragraph')];
      if (!paras.length) return [text()];
      return paras.map(paragraphText);
    }
    if (has('se-quotation')) {
      const q = comp.querySelector('.se-quote');
      const quote = q ? [...q.querySelectorAll('.se-text-paragraph')].map(paragraphText).filter(Boolean).join('\n') || clean(q.innerText) : text();
      const cite = clean(comp.querySelector('.se-cite')?.innerText);
      return [`[인용구-${quoteStyle(comp)}] ${quote}${cite ? ` / ${cite}` : ''}`];
    }
    if (cls.some((c) => /^se-(image|imageGroup|imageStrip|imageSlide|slide|gallery)$/.test(c))) {
      const imgs = comp.querySelectorAll('img').length || 1;
      state.photo += 1;
      const kind = has('se-imageStrip') ? '콜라주' : has('se-imageGroup') || has('se-imageSlide') || has('se-slide') ? '슬라이드' : '';
      const caption = clean(comp.querySelector('.se-caption')?.innerText);
      const head = `[사진 ${state.photo}${imgs > 1 ? ` — ${imgs}장${kind ? ' ' + kind : ' 묶음'}` : ''}]`;
      return caption ? [head, `(사진 설명) ${caption}`] : [head];
    }
    if (has('se-horizontalLine')) return ['[구분선]'];
    if (has('se-sectionTitle')) return [`[소제목] ${text()}`];
    if (has('se-oglink')) {
      const a = comp.querySelector('a[href]');
      return [`[링크] ${clean(comp.querySelector('.se-oglink-title')?.innerText) || text()}${a ? ' ' + a.href : ''}`];
    }
    if (has('se-sticker')) return ['[스티커]'];
    if (has('se-table')) {
      const rows = [...comp.querySelectorAll('tr')].map((tr) => [...tr.children].map((td) => clean(td.innerText)).join(' | '));
      return ['[표]', ...rows];
    }
    if (has('se-video') || has('se-oembed')) return ['[동영상]'];
    if (has('se-placesMap') || has('se-map')) return [`[지도] ${text()}`];
    if (has('se-documentTitle')) return []; // 제목은 머리말에 따로 넣는다
    const t = text();
    const name = cls.find((c) => c.startsWith('se-') && c !== 'se-component' && !c.startsWith('se-l-')) || '알 수 없음';
    return t ? [`[${name}] ${t}`] : [`[${name}]`];
  }

  // ---------- 글 전체 ----------

  function postInfo() {
    const params = new URLSearchParams(location.search);
    const blogId = params.get('blogId') || location.pathname.split('/')[1] || '';
    const logNo = params.get('logNo') || location.pathname.split('/')[2] || '';
    const title =
      clean(document.querySelector('.se-title-text, .se-documentTitle .se-text-paragraph, .pcol1 .htitle')?.innerText) ||
      clean(document.title.replace(/\s*:\s*네이버\s*블로그.*$/, ''));
    const date = clean(document.querySelector('.se_publishDate, .blog2_container .se_publishDate, .date')?.innerText);
    const category = clean(document.querySelector('.blog2_series a, .blog2_series, .cate a')?.innerText);
    const url = blogId && /^\d+$/.test(logNo) ? `https://blog.naver.com/${blogId}/${logNo}` : location.href;
    return { title, date, category, url };
  }

  function collectTags(container) {
    const seen = new Set();
    for (const a of document.querySelectorAll('a, span')) {
      if (container.contains(a)) continue;
      const t = clean(a.textContent);
      if (/^#[^\s#]{1,40}$/.test(t)) seen.add(t);
    }
    return [...seen];
  }

  function postToText() {
    const container = mainContainer();
    if (!container) throw new Error('글 본문을 찾지 못했어요.');
    let comps = [...container.querySelectorAll(':scope > .se-component')];
    if (!comps.length) comps = [...container.querySelectorAll('.se-component')].filter((c) => !c.parentElement.closest('.se-component'));

    const state = { photo: 0 };
    const body = [];
    for (const comp of comps) {
      for (const line of componentLines(comp, state)) {
        // 빈 줄은 하나까지만
        if (line === '' && body[body.length - 1] === '') continue;
        body.push(line);
      }
    }
    while (body[0] === '') body.shift();
    while (body[body.length - 1] === '') body.pop();

    const info = postInfo();
    const tags = collectTags(container);
    const head = [
      `[글] ${info.title}`,
      `[주소] ${info.url}`,
      info.date && `[날짜] ${info.date}`,
      info.category && `[카테고리] ${info.category}`,
      `[사진 수] ${state.photo}`,
    ].filter(Boolean);
    return [...head, '---', ...body, '---', tags.length ? `[태그] ${tags.join(' ')}` : '[태그] (없음)'].join('\n') + '\n';
  }

  // ---------- 클립보드 / 버튼 ----------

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

  function buildButton() {
    const host = document.createElement('div');
    host.id = 'blog-paste-helper-viewer';
    host.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        button{padding:10px 14px;background:#5c4630;color:#fff;border:none;border-radius:22px;cursor:pointer;
               box-shadow:0 4px 12px rgba(0,0,0,.25);font:bold 13px sans-serif}
        button:hover{background:#4a3826}
        .toast{position:absolute;right:0;bottom:48px;white-space:nowrap;background:#2f5d2a;color:#fff;
               padding:6px 10px;border-radius:8px;font:12px sans-serif;display:none}
        .toast.err{background:#a33}
      </style>
      <div class="toast" id="toast"></div>
      <button id="copy" title="인용구·글자색·사진 위치를 표시해서 복사해요">📋 Claude용 복사</button>`;
    document.body.appendChild(host);

    const toast = (msg, err) => {
      const t = root.getElementById('toast');
      t.textContent = msg;
      t.className = 'toast' + (err ? ' err' : '');
      t.style.display = 'block';
      clearTimeout(toast.timer);
      toast.timer = setTimeout(() => (t.style.display = 'none'), 2500);
    };

    root.getElementById('copy').addEventListener('click', async () => {
      try {
        const text = postToText();
        const ok = await copyText(text);
        toast(ok ? `복사했어요 (${text.length.toLocaleString()}자). Claude한테 붙여넣어 주세요` : '복사하지 못했어요', !ok);
      } catch (e) {
        toast(e.message, true);
      }
    });
  }

  // 글 본문이 있는 프레임(글쓰기 화면 제외)에서만 버튼을 띄운다
  let tries = 0;
  const timer = setInterval(() => {
    if (document.body && mainContainer() && !isEditorPage()) {
      clearInterval(timer);
      buildButton();
    } else if (++tries > 30) {
      clearInterval(timer);
    }
  }, 1000);

  // 테스트용
  window.__blogPasteHelperPostToText = postToText;
})();
