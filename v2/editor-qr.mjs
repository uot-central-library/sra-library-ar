import { hasLocal, measure, norm, sameFrame } from './graph.mjs';
import { $, el } from './ui.mjs';

export function setupQr({ getGraph, node, status }) {
  $('base').value = localStorage.getItem('uotnav.base') || new URL('index.html', location.href).href;
  // The neighbour closest to the facing direction, so whoever mounts the sign needs no degrees.
  function facingName(n) {
    const near = getGraph().edges.filter(e => e.a === n.id || e.b === n.id).map(e => node(e.a === n.id ? e.b : e.a)).filter(o => sameFrame(n, o))
      .map(o => ({ o, off: Math.abs(norm(measure(n, o).bearing - n.face)) })).sort((x, y) => x.off - y.off)[0];
    if (!near) return `${n.face}°`;
    return near.off < 45 ? near.o.nameAr : near.off > 135 ? `عكس ${near.o.nameAr}` : `${n.face}° على المخطط`;
  }
  $('makeQr').onclick = () => {
    let base;
    try { base = new URL($('base').value); } catch { return status('اكتب عنواناً صحيحاً.'); }
    localStorage.setItem('uotnav.base', base.href);
    if (base.protocol !== 'https:') status('تنبيه: العنوان ليس HTTPS. لن تعمل الكاميرا على هواتف الطلاب.');
    $('sheets').replaceChildren(...getGraph().nodes.filter(n => n.qr).map(n => {
      const url = new URL(base);
      url.searchParams.set('at', n.id);
      const qr = qrcode(0, 'M');
      qr.addData(url.href);
      qr.make();
      const sheet = el('div', { className: 'sheet' });
      sheet.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true }); // library output of an app-built URL
      sheet.prepend(el('h2', {}, n.nameAr), el('p', { dir: 'ltr' }, n.nameEn));
      if (hasLocal(n) && n.face != null) sheet.append(el('p', { className: 'mount' }, `للتعليق: من يقرأ الملصق يكون وجهه باتجاه ${facingName(n)}.`));
      sheet.dataset.url = url.href;
      return sheet;
    }));
  };
  $('print').onclick = () => print();
}
