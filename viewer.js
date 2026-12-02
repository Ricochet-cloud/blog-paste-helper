// 블로그 붙여넣기 도우미 — 글 보기 화면: "Claude용 복사", "여러 글 내보내기"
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

  const mainContainer = (doc = document) => doc.querySelector('.se-main-container');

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
    const text = () => clean((comp.innerText ?? comp.textContent));

    if (has('se-text')) {
      const paras = [...comp.querySelectorAll('.se-text-paragraph')];
      if (!paras.length) return [text()];
      return paras.map(paragraphText);
    }
    if (has('se-quotation')) {
      const q = comp.querySelector('.se-quote');
      const quote = q ? [...q.querySelectorAll('.se-text-paragraph')].map(paragraphText).filter(Boolean).join('\n') || clean((q.innerText ?? q.textContent)) : text();
      const cite = clean(comp.querySelector('.se-cite')?.textContent);
      return [`[인용구-${quoteStyle(comp)}] ${quote}${cite ? ` / ${cite}` : ''}`];
    }
    if (cls.some((c) => /^se-(image|imageGroup|imageStrip|imageSlide|slide|gallery)$/.test(c))) {
      const imgs = comp.querySelectorAll('img').length || 1;
      state.photo += 1;
      const kind = has('se-imageStrip') ? '콜라주' : has('se-imageGroup') || has('se-imageSlide') || has('se-slide') ? '슬라이드' : '';
      const caption = clean(comp.querySelector('.se-caption')?.textContent);
      const head = `[사진 ${state.photo}${imgs > 1 ? ` — ${imgs}장${kind ? ' ' + kind : ' 묶음'}` : ''}]`;
      return caption ? [head, `(사진 설명) ${caption}`] : [head];
    }
    if (has('se-horizontalLine')) return ['[구분선]'];
    if (has('se-sectionTitle')) return [`[소제목] ${text()}`];
    if (has('se-oglink')) {
      const a = comp.querySelector('a[href]');
      return [`[링크] ${clean(comp.querySelector('.se-oglink-title')?.textContent) || text()}${a ? ' ' + a.href : ''}`];
    }
    if (has('se-sticker')) return ['[스티커]'];
    if (has('se-material')) {
      // 음악·책·영화 같은 정보 카드: 줄마다 나뉜 제목/아티스트를 한 줄로
      const parts = (comp.textContent || '').split(/\n+/).map((x) => clean(x)).filter(Boolean);
      return [`[음악·자료 카드] ${parts.join(' / ')}`];
    }
    if (has('se-table')) {
      const rows = [...comp.querySelectorAll('tr')].map((tr) => [...tr.children].map((td) => clean(td.textContent)).join(' | '));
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

  // 지금 보고 있는 글의 블로그 ID / 글 번호 / 카테고리 번호
  function currentIds(doc = document, href = location.href) {
    const u = new URL(href);
    const params = u.searchParams;
    const path = u.pathname.split('/').filter(Boolean);
    const blogId = params.get('blogId') || (path[0] && !/\.naver$/.test(path[0]) ? path[0] : '') || '';
    const logNo = params.get('logNo') || (path[1] && /^\d+$/.test(path[1]) ? path[1] : '') || '';
    let categoryNo = null;
    for (const a of doc.querySelectorAll('.blog2_series a[href], a[href*="categoryNo="]')) {
      const m = a.getAttribute('href').match(/categoryNo=(\d+)/);
      if (m && m[1] !== '0') {
        categoryNo = m[1];
        break;
      }
    }
    return { blogId, logNo, categoryNo };
  }

  function postInfo(doc = document, href = location.href) {
    const { blogId, logNo } = currentIds(doc, href);
    const title =
      clean(doc.querySelector('.se-title-text, .se-documentTitle .se-text-paragraph, .pcol1 .htitle')?.textContent) ||
      clean((doc.title || '').replace(/\s*:\s*네이버\s*블로그.*$/, ''));
    const date = clean(doc.querySelector('.se_publishDate, .blog2_container .se_publishDate, .date')?.textContent);
    const category = clean(doc.querySelector('.blog2_series a, .blog2_series, .cate a')?.textContent);
    const url = blogId && /^\d+$/.test(logNo) ? `https://blog.naver.com/${blogId}/${logNo}` : href;
    return { title, date, category, url };
  }

  function collectTags(container, doc = document) {
    const seen = new Set();
    for (const a of doc.querySelectorAll('a, span')) {
      if (container.contains(a)) continue;
      const t = clean(a.textContent);
      if (/^#[^\s#]{1,40}$/.test(t)) seen.add(t);
    }
    return [...seen];
  }

  function postToText(doc = document, href = location.href) {
    const container = mainContainer(doc);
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

    const info = postInfo(doc, href);
    let tags = collectTags(container, doc);
    if (!tags.length) {
      // 태그칸을 안 쓰고 본문 끝에 해시태그를 적는 경우
      const last = [...body].reverse().find((l) => l && l !== '[구분선]');
      if (last && /^#\S+(\s+#\S+)*$/.test(last)) tags = last.split(/\s+/);
    }
    const head = [
      `[글] ${info.title}`,
      `[주소] ${info.url}`,
      info.date && `[날짜] ${info.date}`,
      info.category && `[카테고리] ${info.category}`,
      `[사진 수] ${state.photo}`,
    ].filter(Boolean);
    return [...head, '---', ...body, '---', tags.length ? `[태그] ${tags.join(' ')}` : '[태그] (없음)'].join('\n') + '\n';
  }

  // ---------- 여러 글 내보내기 ----------

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // 네이버 글 목록 응답은 JSON 비슷하지만 \' 같은 잘못된 이스케이프가 섞여 있을 수 있다
  function parseLooseJson(text) {
    try {
      return JSON.parse(text);
    } catch (_) {
      return JSON.parse(text.replace(/\\'/g, "'"));
    }
  }

  const decodeTitle = (t) => {
    try {
      return decodeURIComponent(String(t || '').replace(/\+/g, ' '));
    } catch (_) {
      return String(t || '');
    }
  };

  // 글 목록 (최신순). limit 개수만큼 페이지를 넘기며 모은다
  async function listPosts(blogId, categoryNo, limit, signal) {
    const per = 30;
    const posts = [];
    for (let page = 1; posts.length < limit; page++) {
      const url =
        `${location.origin}/PostTitleListAsync.naver?blogId=${encodeURIComponent(blogId)}` +
        `&viewdate=&currentPage=${page}&categoryNo=${categoryNo || 0}&parentCategoryNo=&countPerPage=${per}`;
      const res = await fetch(url, { credentials: 'include', signal });
      if (!res.ok) throw new Error(`글 목록을 못 불러왔어요 (HTTP ${res.status})`);
      const raw = await res.text();
      let data;
      try {
        data = parseLooseJson(raw);
      } catch (_) {
        throw new Error('글 목록 형식이 예상과 달라요: ' + raw.slice(0, 120));
      }
      const list = Array.isArray(data.postList) ? data.postList : [];
      for (const p of list) {
        if (!p.logNo) continue;
        posts.push({ logNo: String(p.logNo), title: decodeTitle(p.title) });
      }
      const total = Number(data.totalCount) || 0;
      if (list.length < per || (total && posts.length >= total)) break;
      await sleep(300);
    }
    return posts.slice(0, limit);
  }

  async function fetchPostText(blogId, logNo, signal) {
    const url =
      `${location.origin}/PostView.naver?blogId=${encodeURIComponent(blogId)}&logNo=${encodeURIComponent(logNo)}` +
      `&redirect=Dlog&widgetTypeCall=true&directAccess=false`;
    const res = await fetch(url, { credentials: 'include', signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return postToText(doc, `https://blog.naver.com/${blogId}/${logNo}`);
  }

  function todayStr() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function downloadText(text, filename) {
    const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  // opts: { limit, sameCategory }, onProgress(msg)
  async function exportPosts(opts, onProgress, signal) {
    const { blogId, categoryNo } = currentIds();
    if (!blogId) throw new Error('블로그 ID를 찾지 못했어요.');
    const cat = opts.sameCategory ? categoryNo : null;
    const catName = opts.sameCategory ? postInfo().category || `카테고리 ${categoryNo}` : '전체';

    onProgress('글 목록을 불러오는 중…');
    const posts = await listPosts(blogId, cat, opts.limit, signal);
    if (!posts.length) throw new Error('불러올 글이 없어요.');

    const parts = [];
    const failed = [];
    for (let i = 0; i < posts.length; i++) {
      if (signal.aborted) throw new DOMException('취소', 'AbortError');
      onProgress(`글 불러오는 중… ${i + 1}/${posts.length}\n${posts[i].title}`);
      try {
        parts.push(await fetchPostText(blogId, posts[i].logNo, signal));
      } catch (e) {
        if (e.name === 'AbortError') throw e;
        failed.push(posts[i]);
        parts.push(`[글] ${posts[i].title}\n[주소] https://blog.naver.com/${blogId}/${posts[i].logNo}\n[가져오기 실패] ${e.message}\n`);
      }
      await sleep(400); // 네이버에 부담 주지 않게 천천히
    }

    const head =
      `# Viva la Vida 글 모음\n` +
      `내보낸 날: ${todayStr()} · 범위: ${catName} 최근 ${posts.length}개` +
      (failed.length ? ` · 실패 ${failed.length}개` : '') +
      `\n글 사이 구분: =====\n\n`;
    const text = head + parts.join('\n=====\n\n');
    const safeCat = catName.replace(/[\\/:*?"<>|\s]+/g, '-');
    downloadText(text, `viva-la-vida_${safeCat}_${posts.length}개_${todayStr()}.md`);
    return { count: posts.length, failed: failed.length, chars: text.length };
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
    const { categoryNo } = currentIds();
    const catName = postInfo().category;
    root.innerHTML = `
      <style>
        *{box-sizing:border-box;font-family:sans-serif}
        .wrap{display:flex;flex-direction:column;align-items:flex-end;gap:8px}
        .pill{padding:10px 14px;background:#5c4630;color:#fff;border:none;border-radius:22px;cursor:pointer;
              box-shadow:0 4px 12px rgba(0,0,0,.25);font-weight:bold;font-size:13px}
        .pill.sub{background:#fffdf7;color:#5c4630;border:1px solid #5c4630}
        .pill:hover{filter:brightness(.95)}
        .toast{background:#2f5d2a;color:#fff;padding:6px 10px;border-radius:8px;font-size:12px;display:none;white-space:pre-wrap;max-width:280px}
        .toast.err{background:#a33}
        .box{width:270px;background:#fffdf7;border:1px solid #c9b99a;border-radius:12px;box-shadow:0 6px 20px rgba(0,0,0,.2);
             padding:12px;font-size:13px;color:#222;display:none}
        .box h4{margin:0 0 8px;color:#5c4630;font-size:14px}
        .row{margin:6px 0}
        .row label{display:block;margin:3px 0;cursor:pointer}
        select{width:100%;padding:5px;border:1px solid #c9b99a;border-radius:6px}
        .go{width:100%;margin-top:8px;padding:9px;border:none;border-radius:8px;background:#5c4630;color:#fff;font-weight:bold;cursor:pointer}
        .go:disabled{background:#cfc5b4;cursor:default}
        .prog{margin-top:8px;font-size:12px;white-space:pre-wrap;color:#5c4630}
        .hint{font-size:11px;color:#8a7b62;margin-top:6px}
      </style>
      <div class="wrap">
        <div class="toast" id="toast"></div>
        <div class="box" id="box">
          <h4>📚 여러 글 내보내기</h4>
          <div class="row">
            <select id="limit">
              <option value="10">최근 10개</option>
              <option value="20" selected>최근 20개</option>
              <option value="50">최근 50개</option>
              <option value="100">최근 100개</option>
              <option value="300">전체 (최대 300개)</option>
            </select>
          </div>
          <div class="row">
            <label><input type="radio" name="cat" value="all" checked> 전체 카테고리</label>
            <label><input type="radio" name="cat" value="same" ${categoryNo ? '' : 'disabled'}> 이 글과 같은 카테고리${catName ? ` (${catName})` : ''}</label>
          </div>
          <button class="go" id="go">.md 파일로 내보내기</button>
          <div class="prog" id="prog"></div>
          <div class="hint">글 하나에 0.5초 정도 걸려요. 받은 파일을 Claude 프로젝트에 넣어두면 매번 붙여넣지 않아도 돼요.</div>
        </div>
        <button class="pill sub" id="bulk">📚 여러 글 내보내기</button>
        <button class="pill" id="copy" title="인용구·글자색·사진 위치를 표시해서 복사해요">📋 Claude용 복사</button>
      </div>`;
    document.body.appendChild(host);
    const $ = (id) => root.getElementById(id);

    const toast = (msg, err) => {
      const t = $('toast');
      t.textContent = msg;
      t.className = 'toast' + (err ? ' err' : '');
      t.style.display = 'block';
      clearTimeout(toast.timer);
      toast.timer = setTimeout(() => (t.style.display = 'none'), 3000);
    };

    $('copy').addEventListener('click', async () => {
      try {
        const text = postToText();
        const ok = await copyText(text);
        toast(ok ? `복사했어요 (${text.length.toLocaleString()}자). Claude한테 붙여넣어 주세요` : '복사하지 못했어요', !ok);
      } catch (e) {
        toast(e.message, true);
      }
    });

    let controller = null;
    $('bulk').addEventListener('click', () => {
      const box = $('box');
      box.style.display = box.style.display === 'block' ? 'none' : 'block';
    });

    $('go').addEventListener('click', async () => {
      if (controller) {
        controller.abort(); // 진행 중이면 취소
        return;
      }
      controller = new AbortController();
      const go = $('go');
      go.textContent = '취소';
      const opts = {
        limit: Number($('limit').value),
        sameCategory: root.querySelector('input[name=cat]:checked').value === 'same',
      };
      try {
        const r = await exportPosts(opts, (m) => ($('prog').textContent = m), controller.signal);
        $('prog').textContent = `✓ ${r.count}개 내보냈어요 (${r.chars.toLocaleString()}자)` +
          (r.failed ? `\n⚠ ${r.failed}개는 못 가져왔어요 (파일 안에 [가져오기 실패]로 표시)` : '') +
          '\n다운로드 폴더를 확인하세요.';
      } catch (e) {
        $('prog').textContent = e.name === 'AbortError' ? '취소했어요.' : `✗ ${e.message}`;
      } finally {
        controller = null;
        go.textContent = '.md 파일로 내보내기';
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
  // 글쓰기 화면(content.js)에서도 같은 변환을 쓰도록 공유 (같은 확장의 콘텐츠 스크립트끼리는 window를 같이 쓴다)
  window.__blogPasteHelperConvert = { componentLines, paragraphText, clean };
})();
