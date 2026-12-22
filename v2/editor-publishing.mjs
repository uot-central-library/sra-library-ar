import { hasLocal } from './graph.mjs';
import { $, el } from './ui.mjs';
import { githubPublisher, pagesTarget, serverPublisher } from './publish.mjs';

export async function setupPublishing({ getGraph, replace, status, getBasis, remember }) {
  // Publishing: our server when it answers, otherwise straight to the GitHub Pages repository.
  const hasServer = (await fetch('api/graph', { cache: 'no-store' }).catch(() => null))?.ok;
  const target = hasServer ? null : pagesTarget(location.href);
  const publisher = hasServer ? serverPublisher() : target && githubPublisher(target);
  $('server').hidden = !publisher;
  if (target) {
    $('secretLabel').textContent = `مفتاح GitHub (للمستودع ${target.repo} فقط)`;
    $('tokenHelp').hidden = false;
    $('tokenOwner').textContent = target.owner;
    $('password').autocomplete = 'off';
  }
  // One publishing action at a time: a double tap must not publish and roll back at once.
  let busy = false;
  const guard = action => async () => {
    if (busy) return;
    busy = true;
    try { await action(); } catch (e) { status(e.message); } finally { busy = false; }
  };
  const later = () => (target ? ' يظهر للطلاب خلال دقائق.' : '');
  async function versions() {
    $('versions').replaceChildren(...(await publisher.history()).map(v => {
      const b = el('button', { type: 'button', textContent: `رجوع للنسخة ${v.label}` });
      b.onclick = guard(async () => {
        await publisher.restore(v.id);
        // The draft no longer matches what is live, so the next publish will ask.
        status('نُشرت النسخة القديمة من جديد.' + later());
        await versions();
      });
      return b;
    }));
  }
  $('login').onclick = guard(async () => {
    await publisher.signIn($('password').value);
    $('password').value = '';
    $('publish').disabled = false;
    status('تم الدخول');
    await versions();
  });
  // What a student would miss, said before it goes live.
  function problems() {
    const found = [];
    const unverified = getGraph().edges.filter(e => !e.verified).length;
    if (!getGraph().demo && unverified) found.push(`${unverified} مقطع غير مؤكد لن يظهر للطلاب.`);
    const mute = getGraph().nodes.filter(n => n.qr && hasLocal(n) && n.face == null).map(n => n.nameAr);
    if (mute.length) found.push(`ملصقات بلا اتجاه (لن يظهر السهم عندها): ${mute.join('، ')}.`);
    return found;
  }
  $('publish').onclick = guard(async () => {
    const live = JSON.stringify(await publisher.load());
    const found = problems();
    if (live !== getBasis()) found.unshift('الخريطة المنشورة تغيّرت أو لم تُحمَّل في هذه المسودة. النشر سيستبدلها.');
    if (found.length && !confirm(`${found.join('\n')}\n\nنشر رغم ذلك؟`)) return status('لم يُنشر.');
    const sent = structuredClone(getGraph()); // edits made while uploading are not part of this publish
    await publisher.publish(sent);
    remember(sent);
    status('تم النشر.' + later());
    await versions();
  });
  $('pull').onclick = guard(async () => {
    const live = await publisher.load();
    replace(live);
    remember(live);
    status('حُمّلت الخريطة المنشورة. التراجع يعيد مسودتك.');
  });
}
