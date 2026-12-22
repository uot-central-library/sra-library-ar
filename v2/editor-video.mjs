// Local storyboard only. Nothing here uploads media, guesses coordinates, or confirms a route.
import { hasGeo, sameFrame } from './graph.mjs';
import { $, el } from './ui.mjs';

const KEY = 'uotnav.video-survey.v1';
const LIMIT = 40;
const TURNS = { straight: 'مستقيم', left: 'يسار', right: 'يمين', back: 'استدارة', arrival: 'وصول' };
const empty = () => ({ source: null, points: [] });
const validPoint = p => p && Number.isFinite(p.time) && p.time >= 0 &&
  typeof p.name === 'string' && p.name.trim() && p.name.length <= 80 &&
  Object.hasOwn(TURNS, p.turn) && typeof p.thumb === 'string' &&
  p.thumb.startsWith('data:image/jpeg;base64,') && p.thumb.length < 100000 &&
  (p.node == null || typeof p.node === 'string');
function restore() {
  try {
    const value = JSON.parse(localStorage.getItem(KEY));
    if (value && typeof value.source === 'string' && Array.isArray(value.points)) {
      return { source: value.source, points: value.points.filter(validPoint).slice(0, LIMIT).sort((a,b) => a.time-b.time) };
    }
  } catch { /* storage can be unavailable; the editor still works */ }
  return empty();
}
const stamp = time => {
  const s = Math.floor(time);
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0') + '.' + Math.floor((time % 1) * 10);
};

function thumbnail(video) {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 256 / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.65);
}

// A video only supplies order. Every proposed edge uses two existing map points.
// An invalid cross-frame pair aborts the entire operation, including earlier pairs.
function propose(g, points) {
  const byId = new Map(g.nodes.map(n => [n.id, n]));
  if (points.length < 2 || points.some(p => !byId.has(p.node))) return null;
  const key = (a,b) => [a,b].sort().join(' ');
  const seen = new Set(g.edges.map(e => key(e.a,e.b)));
  const added = [];
  for (let i = 1; i < points.length; i++) {
    const a = byId.get(points[i-1].node), b = byId.get(points[i].node);
    if (a === b || !(sameFrame(a,b) || (hasGeo(a) && hasGeo(b)))) return null;
    const id = key(a.id,b.id);
    if (!seen.has(id)) { added.push({ a:a.id, b:b.id, verified:false }); seen.add(id); }
  }
  return added;
}

export function createVideoSurvey({ getGraph, change }) {
  const video = $('surveyVideo'), fileInput = $('surveyFile');
  let draft = restore(), url = null, replaced = null; // the old draft, until the new video proves it plays
  const status = message => { $('surveyStatus').textContent = message; };

  function persist(message) {
    try {
      localStorage.setItem(KEY, JSON.stringify(draft));
      status(message);
    } catch { status('لم تُحفظ اللقطات على الجهاز. ستبقى في هذه الصفحة فقط.'); }
  }
  function release() {
    video.pause();
    video.removeAttribute('src');
    video.load();
    if (url) URL.revokeObjectURL(url);
    url = null;
  }
  const ready = () => Boolean(url && video.readyState >= 2 && video.videoWidth && !video.seeking && !video.error);
  function controls() {
    $('surveyCapture').disabled = !ready() || draft.points.length >= LIMIT;
    $('surveyBack').disabled = $('surveyForward').disabled = !url || video.readyState < 1;
    $('surveyTime').textContent = url && Number.isFinite(video.currentTime) ? stamp(video.currentTime) : '—';
  }
  function seek(seconds) {
    if (!url || video.readyState < 1 || video.error) return;
    video.pause();
    const end = Number.isFinite(video.duration) ? Math.max(0, video.duration - 0.02) : Infinity;
    try { video.currentTime = Math.max(0, Math.min(end, seconds)); }
    catch { status('تعذّر الانتقال إلى هذه اللحظة في الفيديو.'); }
  }

  function renderGraph() {
    const nodes = getGraph().nodes;
    $('surveyPoints').replaceChildren(...draft.points.map(p => {
      const seekButton = el('button', { type:'button', textContent:stamp(p.time), disabled:!url, onclick:() => seek(p.time) });
      seekButton.setAttribute('aria-label', 'انتقل إلى اللقطة ' + stamp(p.time));
      const chosen = el('select', {}, el('option', { value:'', textContent:'اختر نقطة مقاسة من الخريطة' }),
        ...nodes.map(n => el('option', { value:n.id, textContent:[n.nameAr, getGraph().areas?.find(a => a.id === n.area)?.nameAr,
          n.floor && 'طابق ' + n.floor, n.id].filter(Boolean).join(' - ') })));
      chosen.value = nodes.some(n=>n.id===p.node) ? p.node : '';
      chosen.onchange = () => { p.node = chosen.value || null; persist('حُفظ ربط اللقطة محلياً.'); renderGraph(); };
      const remove = el('button', { type:'button', textContent:'حذف اللقطة', onclick:() => {
        draft.points = draft.points.filter(x=>x!==p); persist('حُذفت اللقطة محلياً.'); renderGraph();
      }});
      const img = el('img', { src:p.thumb, alt:'لقطة ' + p.name });
      return el('li', {className:'item survey-point'},
        el('div', {className:'survey-frame'}, img, el('div', {},
          el('strong',{}, p.name), el('p',{className:'small'},TURNS[p.turn]), seekButton)),
        el('label', {}, 'ربط بنقطة موجودة ومقاسة', chosen), remove);
    }));
    $('surveyEmpty').hidden = draft.points.length !== 0;
    const edges = propose(getGraph(), draft.points);
    $('surveyLink').disabled = edges === null;
    $('surveyLinkHint').hidden = !draft.points.length || edges !== null;
    $('surveyClear').disabled = !draft.points.length && !url;
    controls();
  }

  fileInput.onchange = () => {
    const file = fileInput.files[0];
    if (!file) return;
    if (file.type && !file.type.startsWith('video/')) {
      fileInput.value = ''; return status('اختر ملف فيديو صالحاً.');
    }
    const source = JSON.stringify([file.name, file.size, file.lastModified]);
    if (draft.source && draft.source !== source && draft.points.length &&
        !confirm('الفيديو مختلف. استبدال المسودة المحلية وحذف لقطاتها السابقة؟')) {
      fileInput.value = ''; return;
    }
    release();
    if (draft.source !== source) { replaced ??= draft; draft = { source, points:[] }; }
    url = URL.createObjectURL(file);
    video.src = url;
    video.load();
    status('الفيديو محلي فقط. انتظر تحميل اللقطة.');
    renderGraph();
  };
  for (const type of ['loadedmetadata','loadeddata','durationchange','timeupdate','seeking','seeked','emptied','canplay']) video.addEventListener(type, controls);
  video.addEventListener('loadeddata', () => {
    if (!replaced) return;
    replaced = null;
    persist('الفيديو محلي فقط. ثبّت نقاط التفتيش.');
  });
  video.addEventListener('error', () => {
    if (!url) return;
    if (replaced) { draft = replaced; replaced = null; }
    release(); fileInput.value = ''; renderGraph();
    status('تعذّر فتح الفيديو. جرّب ملف MP4 أو تنسيق فيديو يدعمه متصفحك.');
  });
  $('surveyBack').onclick = () => seek(video.currentTime - 5);
  $('surveyForward').onclick = () => seek(video.currentTime + 5);
  $('surveyCapture').onclick = () => {
    const name = $('surveyName').value.trim(), turn = $('surveyTurn').value;
    if (!ready() || draft.points.length >= LIMIT) return;
    if (!name || name.length > 80 || !Object.hasOwn(TURNS,turn)) return status('اكتب اسم النقطة وحدد نوع الانعطاف.');
    video.pause();
    try {
      const time = video.currentTime, thumb = thumbnail(video);
      if (!validPoint({ time, name, turn, thumb, node:null })) throw Error('frame');
      draft.points.push({ time, name, turn, thumb, node:null });
      draft.points.sort((a,b)=>a.time-b.time);
      $('surveyName').value = '';
      persist('ثُبّتت اللقطة محلياً. اربطها بنقطة مقاسة عندما تكون جاهزة.');
      renderGraph();
    } catch { status('تعذّر التقاط الصورة. انتظر جاهزية اللقطة وحاول مجدداً.'); }
  };
  $('surveyLink').onclick = () => {
    const edges = propose(getGraph(), draft.points);
    if (!edges) return status('اربط كل لقطة بنقطة صحيحة؛ الانتقال بين مبنيين يحتاج باباً مقاساً.');
    if (!edges.length) return status('كل المقاطع موجودة أصلاً. لم تتغير حالة التحقق.');
    if (change(g => g.edges.push(...edges))) status('أُضيفت المقاطع بالترتيب دون تأكيد. قِسها وامشِها قبل اعتمادها.');
    else status('لم تُضف المقاطع. راجع النقاط المقاسة.');
  };
  $('surveyClear').onclick = () => {
    if (!confirm('حذف الفيديو واللقطات المحلية؟ تبقى نقاط الخريطة والمقاطع التي أضفتها.')) return;
    release(); fileInput.value = ''; draft = empty(); replaced = null;
    try { localStorage.removeItem(KEY); status('حُذفت مسودة الفيديو المحلية.'); }
    catch { status('تعذّر مسح التخزين المحلي. لا توجد لقطات في الصفحة.'); }
    renderGraph();
  };
  window.addEventListener('pagehide', e => { if (!e.persisted) release(); });
  renderGraph();
  return { render:renderGraph };
}
